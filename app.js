'use strict';
const copy=document.querySelector('#copy');
const commands=document.querySelector('#commands');
const status=document.querySelector('#copy-status');
copy.addEventListener('click',async()=>{
  try {await navigator.clipboard.writeText(commands.textContent);status.textContent='Commands copied.';copy.textContent='Copied';}
  catch {const selection=window.getSelection();const range=document.createRange();range.selectNodeContents(commands);selection.removeAllRanges();selection.addRange(range);status.textContent='Commands selected. Copy them using your device menu.';}
});
