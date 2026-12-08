const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8').split('<script>')[1].split('</script>')[0];
const ctx=vm.createContext({});
vm.runInContext(source.slice(source.indexOf('function coachLoads('),source.indexOf('function strengthUpgrade(')),ctx);
const decide=ctx.coachDecision;
const ladder=[{n:'A',kb:true,min:6,max:12},{n:'B',kb:false,min:6,max:12}],base={i:0,w:16,since:0,checked:0};
const h=(d,reps,rir=2,w=16,setup='')=>({d,kind:'fixed',sets:Array.from({length:3},()=>({name:'A',weight:w,reps,rir,setup}))});
const run=(history,weights=[8,16,20],profile=base)=>decide(profile,ladder[0],ladder,weights,history,'');
test('syntax',()=>assert.doesNotThrow(()=>new vm.Script(source)));
test('increase only after two comparable successes',()=>{
 assert.equal(run([h(1,12)]).w,16);
 assert.equal(run([h(1,12),h(2,12)]).w,20);
 assert.equal(run([h(1,12,2,16,'other'),h(2,12)]).w,16);
 assert.equal(run([h(1,12,null),h(2,12)]).w,16);
});
test('adapt at equipment cap or large jump',()=>{
 assert.equal(run([h(1,12),h(2,12)],[8,16]).i,1);
 const a=run([h(1,12),h(2,12)],[8,16,32]);
 assert.equal(a.w,16);assert.equal(a.max,15);
});
test('reduce difficulty only after repeated poor training, suspend pain',()=>{
 assert.equal(run([h(1,3,0)]).w,16);
 assert.equal(run([h(1,3,0),h(2,3,0)]).w,8);
 assert.equal(run([{...h(1,12),pain:['A']}]).blocked,true);
});
test('calibration accepts actual inventory load and does not count as two training successes',()=>{
 const cal={...h(1,8,2,8),calibration:true};cal.sets=cal.sets.slice(0,1);
 assert.equal(run([cal]).w,8);
 const high={...h(1,12),calibration:true};high.sets=high.sets.slice(0,1);
 assert.equal(run([high]).w,20);
 assert.equal(run([high,h(2,12)]).w,16);
});
test('a checked event is not applied twice',()=>assert.equal(run([h(1,12),h(2,12)],[8,16,20],{...base,checked:2}).w,16));

test('bodyweight load must be declared and appropriate to the equipment',()=>{
 const L=[{n:'A',kb:false,lest:'pull',min:5,max:10}],p={i:0,w:0,since:0,checked:0};
 const refs=[h(1,10,2,0),h(2,10,2,0)];
 assert.equal(decide(p,L[0],L,[8],refs,'',{vest:[2],belt:[]}).w,2);
 assert.equal(decide(p,L[0],L,[8],refs,'',{vest:[],belt:[]}).w,0);
 assert.equal(decide(p,L[0],L,[8],refs,'',{vest:[10],belt:[]}).w,0);
 assert.equal(decide({...p,w:2},L[0],L,[8],[h(1,10,2,2,'Ceinture de lest'),h(2,10,2,2,'Gilet lesté')],'',{vest:[2,4],belt:[2]}).w,2);
 assert.equal(ctx.coachLoads({kb:false,lest:'vest'},[8],{belt:[2],vest:[]}).length,1);
});
