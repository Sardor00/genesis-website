import {compile} from './gscript.mjs';
import {execute} from './vm.mjs';
const $ = id => document.getElementById(id);
const examples = {counter:'set count = count + 1;', arithmetic:'set total = (10 + 5) * 3;\nset remaining = total - 7;', assertion:'set balance = 10;\nassert balance == 10;', overflow:'set value = 18446744073709551615 + 1;'};
let last = null;
function status(message,state=''){ $('status').textContent=message; $('status').dataset.state=state; }
function clear(){last=null; $('reuse').disabled=true; for(const id of ['used','count','storage','bytecode']) $(id).textContent='—';}
function reset(){clear(); $('source').value=examples[$('example').value]; $('initial').value='{}'; $('gas').value='1000'; status('Ready to execute.');}
function run(compileOnly){clear();try{const program=compile($('source').value);$('count').textContent=String(program.length);$('bytecode').textContent=program.map((ins,i)=>String(i).padStart(3,'0')+'  '+ins.join(' ')).join('\n');if(compileOnly){status('Compilation successful. No execution performed.','ok');return;}const raw=$('initial').value;if(raw.length>16384)throw new Error('INITIAL_STATE_LIMIT');const initial=JSON.parse(raw);const gas=Number($('gas').value);const result=execute(program,initial,gas);last=result.storage;$('used').textContent=String(result.gasUsed);$('storage').textContent=JSON.stringify(last,null,2);$('reuse').disabled=false;status('Execution successful. No network transaction created.','ok');}catch(e){status('Rejected: '+e.message,'error');}}
$('run').addEventListener('click',()=>run(false));$('compile').addEventListener('click',()=>run(true));$('reset').addEventListener('click',reset);$('example').addEventListener('change',reset);$('reuse').addEventListener('click',()=>{if(last!==null){$('initial').value=JSON.stringify(last,null,2);status('Output copied into initial storage. Run again to continue.','ok');}});
