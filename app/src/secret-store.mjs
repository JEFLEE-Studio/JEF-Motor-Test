import fs from 'node:fs/promises';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';

// 仅使用当前 Windows 用户的加密保护，不复用主工具的任何账号或数据文件。
function codec(operation,input){
  return new Promise((resolve,reject)=>{
    const child=spawn('powershell.exe',['-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',fileURLToPath(new URL('./secret-store.ps1',import.meta.url)),operation],{windowsHide:true,stdio:['pipe','pipe','pipe']});
    let output='',settled=false;
    const finish=(error,value)=>{if(settled)return;settled=true;clearTimeout(timer);error?reject(error):resolve(value);};
    const timer=setTimeout(()=>{child.kill();finish(Error('本机密码处理超时'));},15000);
    child.stdout.on('data',chunk=>{output+=chunk;if(output.length>65536){child.kill();finish(Error('本机密码响应异常'));}});
    child.stderr.resume();
    child.on('error',()=>finish(Error('无法调用 Windows 用户加密保护')));
    child.on('close',code=>finish(code===0?null:Error('无法使用当前 Windows 用户保护设备密码'),output.trim()));
    child.stdin.on('error',()=>{});
    child.stdin.end(Buffer.from(input).toString('base64'));
  });
}
export function encryptedSessionStore(directory,name='motor-connection.encrypted'){
  const filename=path.join(directory,name);
  return {
    async load(){let data;try{data=await fs.readFile(filename,'utf8');}catch(error){if(error.code==='ENOENT')return null;throw error;}return JSON.parse(Buffer.from(await codec('unprotect',data),'base64').toString('utf8'));},
    async save(value){const encrypted=await codec('protect',JSON.stringify(value)),temporary=filename+'.'+randomUUID()+'.tmp';await fs.mkdir(directory,{recursive:true});try{await fs.writeFile(temporary,encrypted,{mode:0o600});await fs.rename(temporary,filename);}finally{await fs.unlink(temporary).catch(()=>{});}},
    async clear(){await fs.unlink(filename).catch(error=>{if(error.code!=='ENOENT')throw error;});}
  };
}
