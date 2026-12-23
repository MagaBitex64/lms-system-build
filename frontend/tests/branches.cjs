const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const {runInNewContext} = require('node:vm');
const path = require('node:path');
const output = ts.transpileModule(fs.readFileSync(path.join(__dirname,'../lib/branches.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText;
const exportsObject={}; runInNewContext(output,{exports:exportsObject,Intl,Date});
const {branchOpen,dailyHours,routeLink,whatsappLink}=exportsObject;
const branch={timezone:'Asia/Almaty',hours:dailyHours(),latitude:42.304739,longitude:69.613946,route_url:'',whatsapp:'77474794383',whatsapp_message:'Сәлем!'};
test('branch clock respects timezone and opening boundaries',()=>{
 for(const [time,expected] of [['03:59',false],['04:00',true],['12:59',true],['13:00',false]]) assert.equal(branchOpen(branch,new Date(`2026-12-21T${time}:00Z`)),expected);
 assert.equal(branchOpen({...branch,hours:{...branch.hours,mon:null}},new Date('2026-12-21T05:00:00Z')),false);
 assert.equal(branchOpen({...branch,hours:null},new Date()),null);
});
test('links are per branch and WhatsApp disappears when unset',()=>{
 assert.equal(routeLink(branch),'https://yandex.kz/maps/?rtext=~42.304739%2C69.613946');
 assert.equal(routeLink({...branch,latitude:43,longitude:76}),'https://yandex.kz/maps/?rtext=~43%2C76');
 assert.equal(routeLink({...branch,route_url:'https://example.com/route'}),'https://example.com/route');
 assert.match(whatsappLink(branch),/^https:\/\/wa.me\/77474794383\?text=/);
 assert.equal(whatsappLink({...branch,whatsapp:''}),null);
});
