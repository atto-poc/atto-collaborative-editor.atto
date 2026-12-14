// Host reference only; no native Atto or browser execution claim.
// Honest unique operation IDs, references to earlier insert IDs, eventual delivery,
// and no capacity rejection in convergence histories. No tombstone GC or undo.
function assert(ok, msg){if(!ok)throw Error(msg)}
function replica(limit=128){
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
    let text="",visible=0;
    function visit(parent){for(const op of children.get(parent)??[]){if(!deleted.has(op.id))text+=op.char;visible++;visit(op.id)}}
    visit(null);
    return {text,reachable:visible,accepted:ops.size};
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
