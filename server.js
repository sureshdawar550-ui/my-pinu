
const express = require('express');
const https = require('https');
const fs = require('fs');

const { initializeApp, getApps, cert } = require('firebase-admin/app');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');

const app = express();

app.use('/api/mock/v6064', express.json({limit:'512kb'}));
const port = process.env.PORT || 3000;

app.use(express.json());

app.get('/', (req, res) => {
    res.json({
        success: true,
        message: "Suresh AI Server is Active on Render!"
    });
});

// Existing Groq AI Teacher
app.get('/api/suresh-ai', (req, res) => {
    const userPrompt = req.query.prompt || "Hello Suresh AI";
    const apiKey = process.env.GROQ_API_KEY;

    if (!apiKey) {
        return res.status(500).json({
            success: false,
            answer: "GROQ_API_KEY Render में सेट नहीं है।"
        });
    }

    const postData = JSON.stringify({
        model: "openai/gpt-oss-20b",
        messages: [
            { role: "user", content: userPrompt }
        ]
    });

    const options = {
        hostname: 'api.groq.com',
        port: 443,
        path: '/openai/v1/chat/completions',
        method: 'POST',
        headers: {
            'Authorization': `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
            'Content-Length': Buffer.byteLength(postData)
        }
    };

    const groqReq = https.request(options, (groqRes) => {
        let responseData = '';

        groqRes.on('data', chunk => {
            responseData += chunk;
        });

        groqRes.on('end', () => {
            try {
                const data = JSON.parse(responseData);

                if (data.error) {
                    return res.json({
                        success: false,
                        question: userPrompt,
                        answer: "Groq Error: " + data.error.message
                    });
                }

                res.json({
                    success: true,
                    question: userPrompt,
                    answer: data.choices[0].message.content
                });
            } catch (error) {
                res.status(500).json({
                    success: false,
                    question: userPrompt,
                    answer: "API Error"
                });
            }
        });
    });

    groqReq.on('error', () => {
        res.status(500).json({
            success: false,
            question: userPrompt,
            answer: "Server Error"
        });
    });

    groqReq.write(postData);
    groqReq.end();
});

// Google Gemini Integration
async function askGemini(prompt) {
    const apiKey = process.env.GEMINI_API_KEY;
    const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";

    if (!apiKey) {
        throw new Error("GEMINI_API_KEY missing");
    }

    const response = await fetch(
        "https://generativelanguage.googleapis.com/v1beta/models/" +
        encodeURIComponent(model) +
        ":generateContent",
        {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "x-goog-api-key": apiKey
            },
            body: JSON.stringify({
                contents: [{
                    parts: [{ text: prompt }]
                }],
                generationConfig: {
                    temperature: 0.2,
                    maxOutputTokens: 2048
                }
            }),
            signal: AbortSignal.timeout(60000)
        }
    );

    const data = await response.json();

    if (!response.ok) {
        throw new Error("Gemini HTTP " + response.status);
    }

    const answer = data.candidates?.[0]?.content?.parts
        ?.filter(part => !part.thought)
        .map(part => part.text || "")
        .join("");

    if (!answer) {
        throw new Error("Empty Gemini response");
    }

    return answer;
}

// Gemini status
app.get('/api/gemini/status', (req, res) => {
    res.json({
        success: Boolean(process.env.GEMINI_API_KEY),
        provider: "Google Gemini",
        model: process.env.GEMINI_MODEL || "gemini-2.5-flash",
        message: "Gemini configuration status"
    });
});

// Gemini test
app.post('/api/gemini/test', async (req, res) => {
    const token = process.env.ADMIN_TEST_TOKEN;

    if (!token || req.headers['x-admin-token'] !== token) {
        return res.status(401).json({
            success: false,
            message: "Unauthorized"
        });
    }

    try {
        const answer = await askGemini(
            "What is 25 + 25? Reply with only the number."
        );

        res.json({
            success: true,
            provider: "Google Gemini",
            answer: answer
        });

    } catch (error) {
        res.status(502).json({
            success: false,
            message: error.message
        });
    }
});

// Firebase Admin SDK FIX
let pmFirebaseDb = null;

try {
    const credentials = JSON.parse(
        fs.readFileSync(
            '/etc/secrets/firebase-admin.json',
            'utf8'
        )
    );

    const firebaseApp = getApps().length === 0
        ? initializeApp({
            credential: cert(credentials)
        })
        : getApps()[0];

    pmFirebaseDb = getFirestore(firebaseApp);

    console.log("Firebase Admin initialized");

} catch (error) {
    console.error(
        "Firebase initialization failed:",
        error.code || "",
        error.message
    );
}

// Firebase read/write test
app.post('/api/firebase/test', async (req, res) => {
    const token = process.env.ADMIN_TEST_TOKEN;

    if (!token || req.headers['x-admin-token'] !== token) {
        return res.status(401).json({
            success: false,
            message: "Unauthorized"
        });
    }

    if (!pmFirebaseDb) {
        return res.status(503).json({
            success: false,
            message: "Firebase not initialized"
        });
    }

    try {
        const ref = pmFirebaseDb
            .collection('_system')
            .doc('health');

        await ref.set({
            status: "active",
            updatedAt: FieldValue.serverTimestamp()
        });

        const snapshot = await ref.get();

        res.json({
            success: snapshot.exists &&
                     snapshot.data().status === "active",
            database: "Cloud Firestore",
            message: "Firebase read/write test completed"
        });

    } catch (error) {
        console.error(
            "Firestore test failed:",
            error.code || "",
            error.message
        );

        res.status(502).json({
            success: false,
            message: "Firebase read/write failed",
            code: error.code || "UNKNOWN"
        });
    }
});

// Existing V6064 Mock Test
require('./pm-mock-v6064/routes.cjs').mount(app);

// Start Server
app.listen(port, '0.0.0.0', () => {
    console.log(`Server running on port ${port}`);
});
