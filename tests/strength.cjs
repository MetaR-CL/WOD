const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const html=fs.readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8');
const script=html.split('<script>')[1].split('</script>')[0];
const ctx=vm.createContext({});
vm.runInContext(script.slice(script.indexOf('function strengthPoints('),script.indexOf('function strengthUpgrade(')),ctx);
const {strengthPoints,strengthComparable,strengthReady}=ctx;
const session=(d,w,reps,setup='',rir=2)=>({d,kind:'fixed',sets:reps.map(n=>({name:'X',weight:w,reps:n,setup,rir}))});
test('V2 script parses',()=>assert.doesNotThrow(()=>new vm.Script(script)));
test('excludes incomplete, mixed, painful and legacy series',()=>{
 const mixed=session(2,2,[7,7,7]);mixed.sets[0].weight=3;
 const legacy={...session(3,2,[7,7,7]),kind:'volume'};
 const painful={...session(4,2,[7,7,7]),pain:['X']};
 assert.equal(strengthPoints([session(1,2,[7,7]),mixed,legacy,painful,session(5,2,[7,7,7])],'X').length,1);
});
test('compares identical loads and setup only, including bodyweight',()=>{
 const pts=strengthPoints([session(1,0,[6,6,6]),session(2,0,[7,7,6]),session(3,2,[5,5,5]),session(4,0,[8,8,8],'lower')],'X');
 assert.equal(strengthComparable(pts,0,'').length,2);
 assert.equal(strengthComparable(pts,0,'')[1].total,20);
 assert.equal(strengthReady(pts,0,'',6),false);
 assert.equal(strengthReady(pts.slice(0,2),0,'',6),true);
});
test('load recommendation needs two references with explicit RIR >= 1',()=>{
 assert.equal(strengthReady(strengthPoints([session(1,0,[10,10,10],'',null),session(2,0,[10,10,10])],'X'),0,'',10),false);
 assert.equal(strengthReady(strengthPoints([session(1,0,[10,10,10],'',0),session(2,0,[10,10,10])],'X'),0,'',10),false);
 assert.equal(strengthReady(strengthPoints([session(1,0,[10,10,10]),session(2,0,[10,10,10])],'X'),0,'',10),true);
});
