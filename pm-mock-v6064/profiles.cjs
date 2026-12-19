'use strict';
// Dated reference practice blueprints: no claim of official fixed subject quotas.
// Current affairs intentionally excluded from generated static sets.
const jail = {n:100,minutes:120,points:1,pen:.25,groups:[[20,['gk','mp']],[20,['hindi']],[20,['english']],[20,['math']],[20,['science']]],ref:'MPESB March 2026 reference; confirm amendments'};
const profiles = {
 'MP Police':{n:100,minutes:120,points:1,pen:0,groups:[[35,['mp','gk']],[35,['reason']],[20,['math']],[10,['science']]],ref:'MPESB 2026 GD reference, internal practice split'},
 'पटवारी':{n:200,minutes:180,points:1,pen:0,groups:[[25,['science']],[25,['hindi']],[25,['english']],[25,['math']],[25,['gk','mp']],[25,['computer']],[25,['reason']],[25,['management']]],ref:'MPESB Group 2 Sub Group 4 2022 reference; internal 25-question allocation'},
 'जेल प्रहरी':jail,'वनरक्षक':jail,'MP Forest Guard':jail,
 'SSC GD':{n:80,minutes:60,points:2,pen:.25,groups:[[20,['reason']],[20,['gk','science']],[20,['math']],[20,['hindi']]],ref:'SSC GD 2026 Hindi practice'},
 'SSC CHSL':{n:100,minutes:60,points:2,pen:.5,groups:[[25,['english']],[25,['reason']],[25,['math']],[25,['gk','science']]],ref:'SSC CHSL Tier I 2025 reference'},
 'RRB Group D':{n:100,minutes:90,points:1,pen:1/3,groups:[[25,['science']],[25,['math']],[30,['reason']],[20,['gk']]],ref:'CEN 08/2024 reference'},
 'RRB NTPC':{n:100,minutes:90,points:1,pen:1/3,groups:[[40,['gk','science','computer']],[30,['math']],[30,['reason']]],ref:'CEN 07/2025 UG CBT 1 reference'},
 'RRB NTPC CBT 2':{n:120,minutes:90,points:1,pen:1/3,groups:[[50,['gk','science','computer']],[35,['math']],[35,['reason']]],ref:'CEN 07/2025 UG CBT 2 reference'},
 'RPF Constable':{n:120,minutes:90,points:1,pen:1/3,groups:[[35,['math']],[35,['reason']],[50,['gk','science']]],ref:'CEN 02/2024 reference'},
 'RPF SI':{n:120,minutes:90,points:1,pen:1/3,groups:[[35,['math']],[35,['reason']],[50,['gk','science']]],ref:'CEN 01/2024 reference'},
 'NEET UG':{n:180,minutes:180,points:4,pen:1,groups:[[45,['physics']],[45,['chem']],[90,['bio']]],ref:'NTA 2026 reference; diagram-based coverage pending'}
};
const canonical = exam=>exam==='MP Forest Guard'?'वनरक्षक':exam;
module.exports={profiles,canonical};
