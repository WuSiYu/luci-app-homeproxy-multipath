// Emits a standalone browser fixture using the production renderer and real DOM.
// This is layout/interaction validation, not an installed LuCI/rpcd end-to-end test.
const fs = require('node:fs');
const [source, log, target] = process.argv.slice(2);
const sample = fs.readFileSync(log, 'utf8').split('\n').filter(line => line.includes('STATUS ')).at(-1);
const document = JSON.parse(sample.slice(sample.indexOf('STATUS ') + 7));
const fixture = JSON.stringify(document).replaceAll('<', '\\u003c');
const renderer = JSON.stringify(fs.readFileSync(source, 'utf8')).replaceAll('<', '\\u003c');
fs.writeFileSync(target, `<!doctype html><meta charset="utf-8"><title>Multipath browser test</title>
<style>body{font:14px Arial,sans-serif;margin:20px;background:#f5f5f5;color:#333}button,select{font:inherit}*{box-sizing:border-box}</style>
<body><script>
String.prototype.format=function(...args){let i=0;return this.replace(/%(0?)(\\d*)([sd])/g,(_,z,w,t)=>String(t==='d'?Math.trunc(args[i++]):args[i++]).padStart(+w,z?'0':' '));};
const fixture=${fixture};
function current(){fixture.generated_at=new Date().toISOString();if(fixture.node.logical.remote_sender){fixture.node.logical.remote_sender.updated_at=fixture.generated_at;fixture.node.logical.remote_sender.stale=false;}return {nodes:[fixture]};}
const page=new Function('view','rpc','poll','_','L',${renderer})(
 {extend:value=>value},{declare:()=>()=>Promise.resolve(current())},
 {add:(callback,interval)=>{if(interval!==1)throw Error('poll interval');setInterval(callback,1000);}},value=>value,{});
document.body.append(page.render(current()));
window.addEventListener('load',()=>{
 try{
  const overflow=()=>{if(document.documentElement.scrollWidth>innerWidth+1)throw Error('horizontal overflow '+document.documentElement.scrollWidth+'/'+innerWidth);};
  for(const mode of ['Control screen','Flow map','Schematic']){
   [...document.querySelectorAll('.mp-seg button')].find(b=>b.textContent===mode).click();
   if(!document.querySelector(mode==='Control screen'?'.mp-hmi':(mode==='Flow map'?'.mp-sankey':'.mp-diagram')))throw Error('missing view '+mode);
   overflow();
  }
  const details=document.querySelector('details');details.open=true;
  details.dispatchEvent(new Event('toggle'));page.result=current();page.renderStatus();
  if(!document.querySelector('details').open)throw Error('fold state lost');
  const keep=document.querySelector('.mp-leg-g');page.result=current();page.renderStatus();
  if(document.querySelector('.mp-leg-g')!==keep)throw Error('rebuilt on update');
  const result=document.createElement('pre');result.id='test-result';result.textContent='PASS browser '+innerWidth+'x'+innerHeight;document.body.append(result);
 }catch(error){document.title='FAIL';document.body.append(String(error));}
});
</script>`);
