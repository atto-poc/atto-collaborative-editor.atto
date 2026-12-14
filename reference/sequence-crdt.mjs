// Host reference only; no native Atto or browser execution claim.
// Honest unique operation IDs, references to earlier insert IDs, eventual delivery,
// and no capacity rejection in convergence histories. No tombstone GC or undo.
function assert(ok, msg){if(!ok)throw Error(msg)}
function replica(limit=128){
  if(!Number.isSafeInteger(limit)||limit<1||limit>16384)throw RangeError("invalid replica capacity");
  const ops=new Map();
  function normalize(op){
    // Admit decoded plain data only. Reject accessors, inherited fields and
    // unknown keys before reading any operation value.
    if(!op||typeof op!=="object"||![Object.prototype,null].includes(Object.getPrototypeOf(op)))throw Error("invalid record");
    const descriptors=Object.getOwnPropertyDescriptors(op);
    const keys=Reflect.ownKeys(descriptors);
    const kind=descriptors.kind?.value;
    const expected=kind==="insert"?["clock","actor","kind","ref","char"]:["clock","actor","kind","ref"];
    if(keys.length!==expected.length||!expected.every(k=>Object.hasOwn(descriptors,k)&&Object.hasOwn(descriptors[k],"value")))throw Error("invalid fields");
    op=Object.fromEntries(expected.map(k=>[k,descriptors[k].value]));
    if(!op||!Number.isSafeInteger(op.clock)||op.clock<1||!["a","b","c"].includes(op.actor)||!["insert","delete"].includes(op.kind))throw Error("invalid op");
    const id=`${op.clock}:${op.actor}`;
    const ref=op.ref;
    if(ref!==null){
      if(typeof ref!=="string"||ref.length>18||!/^[1-9][0-9]*:[abc]$/.test(ref)||!Number.isSafeInteger(Number(ref.split(":")[0]))||Number(ref.split(":")[0])>=op.clock)throw Error("invalid reference");
    }
    if(op.kind==="insert"){
      if(typeof op.char!=="string"||op.char.length>2||[...op.char].length!==1||/[\uD800-\uDFFF]/u.test(op.char))throw Error("invalid scalar");
    }else if(ref===null||op.char!==undefined)throw Error("invalid deletion");
    const canonical=JSON.stringify([op.clock,op.actor,op.kind,ref,op.char??null]);
    return {id,clock:op.clock,actor:op.actor,kind:op.kind,ref,char:op.char,canonical};
  }
  function merge(batch){
    if(!Array.isArray(batch)||batch.length>16384)throw RangeError("invalid batch");
    const staged=new Map();
    for(let i=0;i<batch.length;i++){
      const d=Object.getOwnPropertyDescriptor(batch,String(i));
      if(!d||!Object.hasOwn(d,"value"))throw Error("invalid batch item");
      const op=d.value;
      const entry=normalize(op);
      const old=ops.get(entry.id)??staged.get(entry.id);
      if(old){if(old.canonical!==entry.canonical)throw Error("identity collision");continue}
      if(ops.size+staged.size>=limit)throw Error("capacity");
      staged.set(entry.id,entry);
    }
    for(const [id,entry] of staged)ops.set(id,entry);
    return staged.size;
  }
  function receive(op){return merge([op])===1}
  function snapshot(){
    return [...ops.values()].sort((a,b)=>a.clock-b.clock||(a.actor<b.actor?-1:a.actor>b.actor?1:0))
      .map(({clock,actor,kind,ref,char})=>kind==="insert"?{clock,actor,kind,ref,char}:{clock,actor,kind,ref});
  }
  // Exact-inventory delta: Lamport clocks are not gap-free sequence numbers.
  // Never infer delivery of an earlier operation from a later clock.
  function delta(peer){
    if(!Array.isArray(peer)||peer.length>16384)throw RangeError("invalid inventory");
    const known=new Map();
    for(let i=0;i<peer.length;i++){
      const d=Object.getOwnPropertyDescriptor(peer,String(i));
      if(!d||!Object.hasOwn(d,"value"))throw Error("invalid inventory item");
      const op=normalize(d.value),old=known.get(op.id)??ops.get(op.id);
      if(old&&old.canonical!==op.canonical)throw Error("identity collision");
      known.set(op.id,op);
    }
    return snapshot().filter(op=>!known.has(op.clock+":"+op.actor));
  }
  function view(){
    const children=new Map(), deleted=new Set();
    for(const op of ops.values()){
      if(op.kind==="delete"){deleted.add(op.ref);continue}
      if(!children.has(op.ref))children.set(op.ref,[]);
      children.get(op.ref).push(op);
    }
    for(const list of children.values())list.sort((a,b)=>a.clock-b.clock||(a.actor<b.actor?-1:a.actor>b.actor?1:0));
    const output=[], visited=new Set(), stack=[...(children.get(null)??[])].reverse();
    while(stack.length){
      const op=stack.pop();visited.add(op.id);
      if(!deleted.has(op.id))output.push(op.char);
      const descendants=children.get(op.id)??[];
      for(let i=descendants.length-1;i>=0;i--)stack.push(descendants[i]);
    }
    // Missing parents and delete-as-parent references never become visible.
    // Report unresolved insertions separately from valid tombstones.
    const unresolved=Array.from(ops.values()).filter(op=>op.kind==="insert"&&!visited.has(op.id)).length;
    const unresolvedDeletes=Array.from(ops.values()).filter(op=>op.kind==="delete"&&!visited.has(op.ref)).length;
    return {text:output.join(""),reachable:visited.size,accepted:ops.size,unresolved,unresolvedDeletes};
  }
  return {receive,view,merge,snapshot,delta};
}
function* permutations(xs){if(!xs.length){yield [];return}for(let i=0;i<xs.length;i++)for(const rest of permutations(xs.filter((_,j)=>i!==j)))yield [xs[i],...rest]}
function tests(){
  const a={clock:1,actor:"a",kind:"insert",ref:null,char:"A"};
  const b={clock:1,actor:"b",kind:"insert",ref:null,char:"🌱"};
  const c={clock:2,actor:"a",kind:"insert",ref:"1:a",char:"x"};
  const d={clock:2,actor:"b",kind:"delete",ref:"1:a"};
  const e={clock:3,actor:"c",kind:"insert",ref:"2:a",char:"!"};
  const left=replica(),right=replica();
  for(const op of [a,c])left.receive(op);
  for(const op of [b,d])right.receive(op);
  assert(left.view().text==="Ax"&&right.view().text==="🌱","partition");
  let histories=0;
  for(const order of permutations([a,b,c,d,e])){
    const r=replica();
    for(const op of order){assert(r.receive(op),"first delivery");assert(!r.receive(op),"duplicate")}
    assert(r.view().text==="x!🌱"&&r.view().accepted===5&&r.view().reachable===4,"convergence");
    histories++;
  }
  for(const op of [b,d,e])left.receive(op);
  for(const op of [e,c,a])right.receive(op);
  assert(left.view().text===right.view().text&&left.view().text==="x!🌱","partition heal");
  for(const bad of [{...a,char:"Z"},{...a,clock:4,ref:"4:a"},{...a,clock:5,char:"\ud800"}]){
    let rejected=false;try{left.receive(bad)}catch{rejected=true}assert(rejected,"reject malformed/conflict");
  }
  const bounded=replica(1);bounded.receive(a);assert(!bounded.receive(a),"retry at cap");let rejected=false;try{bounded.receive(b)}catch{rejected=true}assert(rejected&&bounded.view().text==="A","capacity atomic");
  return histories;
}
console.log("PASS editor convergence",tests(),"permutations");

function hardeningTests(){
  for(const capacity of [0,-1,1.5,NaN,Infinity,16385,"128"]){
    let rejected=false;try{replica(capacity)}catch{rejected=true}assert(rejected,"invalid capacity");
  }
  const deep=replica(16384);
  for(let i=1;i<=16384;i++)deep.receive({clock:i,actor:"a",kind:"insert",ref:i===1?null:(i-1)+":a",char:"x"});
  assert(deep.view().text.length===16384&&deep.view().unresolved===0,"deep traversal");
  const root={clock:1,actor:"a",kind:"insert",ref:null,char:"R"};
  const tomb={clock:2,actor:"b",kind:"delete",ref:"1:a"};
  const invalid={clock:3,actor:"c",kind:"insert",ref:"2:b",char:"I"};
  const descendant={clock:4,actor:"c",kind:"insert",ref:"3:c",char:"D"};
  let cases=0;
  for(const order of permutations([root,tomb,invalid,descendant])){
    const r=replica();for(const op of order)r.receive(op);
    const v=r.view();assert(v.text===""&&v.reachable===1&&v.unresolved===2&&v.unresolvedDeletes===0,"unresolved deterministic");cases++;
  }
  const r=replica();r.receive(tomb);assert(r.view().unresolvedDeletes===1,"missing delete target");r.receive(root);assert(r.view().unresolvedDeletes===0&&r.view().text==="","late target");
  return {deep:16384,invalidCapacities:7,invalidReferencePermutations:cases};
}
console.log("PASS bounded iterative CRDT",JSON.stringify(hardeningTests()));

function batchTests(){
  const all=[{clock:1,actor:"a",kind:"insert",ref:null,char:"A"},
    {clock:1,actor:"b",kind:"insert",ref:null,char:"B"},
    {clock:2,actor:"a",kind:"insert",ref:"1:a",char:"x"},
    {clock:2,actor:"b",kind:"delete",ref:"1:a"},
    {clock:3,actor:"c",kind:"insert",ref:"2:a",char:"!"}];
  const subset=m=>all.filter((_,i)=>m&(1<<i));
  const same=(a,b)=>JSON.stringify(a.snapshot())===JSON.stringify(b.snapshot())&&JSON.stringify(a.view())===JSON.stringify(b.view());
  let pairs=0;
  for(let a=0;a<32;a++)for(let b=0;b<32;b++){
    const left=replica(),right=replica(),want=replica();
    left.merge(subset(a));right.merge(subset(b));want.merge(subset(a|b));
    const l=left.snapshot(),r=right.snapshot();
    left.merge(r);right.merge(l);
    assert(same(left,right)&&same(left,want),"union and convergence");
    assert(left.merge(r)===0&&same(left,want),"idempotence");pairs++;
  }
  const r=replica(2);r.receive(all[0]);const before=JSON.stringify(r.snapshot());
  for(const bad of [[all[1],all[2]],[all[1],{...all[0],char:"Z"}],[all[1],{...all[1],char:"X"}],[all[1],null]]){
    let rejected=false;try{r.merge(bad)}catch{rejected=true}
    assert(rejected&&JSON.stringify(r.snapshot())===before,"atomic batch rejection");
  }
  const exported=r.snapshot();exported[0].char="Z";exported.push(all[1]);
  assert(JSON.stringify(r.snapshot())===before,"snapshot isolation");
  assert(r.merge([all[1],all[1]])===1,"batch deduplication");
  return {pairs,atomicRejections:4,snapshotIsolation:true};
}
console.log("PASS atomic CRDT batch merge",JSON.stringify(batchTests()));

function strictRecords(){
  const r=replica(),a={clock:1,actor:"a",kind:"insert",ref:null,char:"A"},b={...a,clock:2};
  r.receive(a);const before=JSON.stringify(r.snapshot());
  let invoked=0;const getter={...b};Object.defineProperty(getter,"char",{get(){invoked++;return "B"}});
  const inherited=Object.create(b),array=[];Object.defineProperty(array,"0",{get(){invoked++;return b}});
  const sparse=Array(2);sparse[1]=b;
  const symbol={...b,[Symbol("hidden")]:1};
  let rejected=0;
  for(const batch of [[b,{...b,clock:3,extra:true}],[getter],[inherited],array,sparse,[symbol],[{clock:2,actor:"a",kind:"delete",ref:"1:a",char:undefined}]]){
    let failed=false;try{r.merge(batch)}catch{failed=true}
    assert(failed&&JSON.stringify(r.snapshot())===before,"strict atomic record rejection");rejected++;
  }
  assert(invoked===0,"accessor never executed");
  assert(r.receive(JSON.parse(JSON.stringify(b)))&&r.view().text==="AA","decoded data admitted");
  return rejected;
}
console.log("PASS strict CRDT records",strictRecords());

function deltaTests(){
  const all=[{clock:1,actor:"a",kind:"insert",ref:null,char:"A"},
    {clock:7,actor:"a",kind:"insert",ref:"1:a",char:"x"},
    {clock:12,actor:"a",kind:"delete",ref:"1:a"},
    {clock:9,actor:"b",kind:"insert",ref:null,char:"B"},
    {clock:13,actor:"c",kind:"insert",ref:"7:a",char:"!"}];
  const subset=m=>all.filter((_,i)=>m&(1<<i));
  let pairs=0,transmitted=0;
  for(let a=0;a<32;a++)for(let b=0;b<32;b++){
    const left=replica(),right=replica(),want=replica();
    left.merge(subset(a));right.merge(subset(b));want.merge(subset(a|b));
    const l=left.delta(right.snapshot()),r=right.delta(left.snapshot());
    assert(l.length===subset(a&~b).length&&r.length===subset(b&~a).length,"exact missing operations");
    left.merge(r);right.merge(l);
    assert(JSON.stringify(left.snapshot())===JSON.stringify(want.snapshot())&&JSON.stringify(right.view())===JSON.stringify(want.view()),"delta convergence");
    assert(left.delta(right.snapshot()).length===0,"quiescent delta");
    pairs++;transmitted+=l.length+r.length;
  }
  const r=replica();r.merge(all);const before=JSON.stringify(r.snapshot());
  const laterOnly=[all[2]],missing=r.delta(laterOnly);
  assert(missing.some(x=>x.clock===1),"clock holes not suppressed");
  let denied=0;
  for(const inventory of [[{...all[0],char:"Z"}],[all[0],{...all[0],char:"Z"}],Array(1),[null]]){
    try{r.delta(inventory)}catch{denied++}
    assert(JSON.stringify(r.snapshot())===before,"inventory cannot mutate local replica");
  }
  assert(denied===4,"bad inventory rejected");
  return {pairs,transmitted,denied};
}
console.log("PASS exact CRDT delta",JSON.stringify(deltaTests()));

function scalarBounds(){
  const r=replica(),a={clock:1,actor:"a",kind:"insert",ref:null,char:"🌱"};
  assert(r.receive(a),"astral scalar");
  const before=JSON.stringify(r.snapshot());
  let denied=0;
  for(const bad of [{...a,clock:2,char:"x".repeat(1048576)},{...a,clock:2,ref:"9".repeat(1048576)+":a"},{...a,clock:2,char:"ab"},{...a,clock:2,char:"\ud800"},{...a,clock:2,ref:"9007199254740992:a"}]){
    let failed=false;try{r.merge([{...a,clock:3},bad])}catch{failed=true}
    assert(failed&&JSON.stringify(r.snapshot())===before,"oversize/malformed data atomic rejection");denied++;
  }
  const high=replica();high.receive({...a,clock:Number.MAX_SAFE_INTEGER-1});
  assert(high.receive({...a,clock:Number.MAX_SAFE_INTEGER,ref:(Number.MAX_SAFE_INTEGER-1)+":a"}),"largest safe reference");
  return denied;
}
console.log("PASS bounded scalar admission",scalarBounds());
