// Host reference only; no native Atto or browser execution claim.
// Honest unique operation IDs, references to earlier insert IDs, eventual delivery,
// and no capacity rejection in convergence histories. No tombstone GC or undo.
function assert(ok, msg){if(!ok)throw Error(msg)}
function replica(limit=128){
  if(!Number.isSafeInteger(limit)||limit<1||limit>16384)throw RangeError("invalid replica capacity");
  const ops=new Map();
  function receive(op){
    if(!op||!Number.isSafeInteger(op.clock)||op.clock<1||!["a","b","c"].includes(op.actor)||!["insert","delete"].includes(op.kind))throw Error("invalid op");
    const id=`${op.clock}:${op.actor}`;
    const ref=op.ref;
    if(ref!==null){
      if(typeof ref!=="string"||!/^[1-9][0-9]*:[abc]$/.test(ref)||!Number.isSafeInteger(Number(ref.split(":")[0]))||Number(ref.split(":")[0])>=op.clock)throw Error("invalid reference");
    }
    if(op.kind==="insert"){
      if(typeof op.char!=="string"||[...op.char].length!==1||/[\uD800-\uDFFF]/u.test(op.char))throw Error("invalid scalar");
    }else if(ref===null||op.char!==undefined)throw Error("invalid deletion");
    const canonical=JSON.stringify([op.clock,op.actor,op.kind,ref,op.char??null]);
    if(ops.has(id)){if(ops.get(id).canonical!==canonical)throw Error("identity collision");return false}
    if(ops.size>=limit)throw Error("capacity");
    ops.set(id,{id,clock:op.clock,actor:op.actor,kind:op.kind,ref,char:op.char,canonical});
    return true;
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
  return {receive,view};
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
