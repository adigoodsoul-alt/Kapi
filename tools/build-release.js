// Build a standalone offline setup from the exact packaged release.
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {buildRC,RC_VERSION} from './build-rc.js';
const version=JSON.parse(fs.readFileSync('package.json','utf8')).version;
if(version!==RC_VERSION||!/^\d+\.\d+\.\d+$/.test(version))throw Error('version mismatch');
const pack=path.resolve('dist/Kapi-'+version+'-win-x64');
const setup=path.resolve('dist/Kapi-Setup-'+version+'.exe');
if(fs.existsSync(setup))throw Error('destination exists');
if(!fs.existsSync(pack))buildRC(pack);
if(JSON.parse(fs.readFileSync(path.join(pack,'release-info.json'))).version!==version)throw Error('bad package version');
const work=fs.mkdtempSync(path.resolve('dist/setup-build-'));
const csc=path.join(process.env.WINDIR,'Microsoft.NET/Framework64/v4.0.30319/csc.exe');
const source=path.resolve('tools/installer/Setup.cs');
const common=['/nologo','/target:winexe','/platform:x64','/optimize+','/codepage:65001',
  '/win32icon:'+path.resolve('build/icon.ico'),'/r:System.Windows.Forms.dll',
  '/r:System.IO.Compression.dll','/r:System.IO.Compression.FileSystem.dll','/r:Microsoft.CSharp.dll'];
const run=(exe,args)=>execFileSync(exe,args,{stdio:'inherit',windowsHide:true});
try{
  const zip=path.join(work,'payload.zip');
  // Use the built-in .NET compression API, with literal escaped paths.
  const q=s=>"'"+s.replaceAll("'","''")+"'";
  const script="Add-Type -AssemblyName System.IO.Compression.FileSystem; Add-Type -AssemblyName System.IO.Compression; "+
    "[IO.Compression.ZipFile]::CreateFromDirectory("+q(pack)+","+q(zip)+",[IO.Compression.CompressionLevel]::Optimal,$false); "+
    "$z=[IO.Compression.ZipFile]::Open("+q(zip)+",[IO.Compression.ZipArchiveMode]::Update); "+
    "try{$e=$z.CreateEntry('install-version.txt');$w=New-Object IO.StreamWriter($e.Open(),(New-Object Text.UTF8Encoding($false)));try{$w.Write("+q(version)+")}finally{$w.Dispose()}}finally{$z.Dispose()}";
  run('powershell.exe',['-NoProfile','-NonInteractive','-Command','$ErrorActionPreference="Stop";'+script]);
  const helper=path.join(work,'Kapi-Maintenance.exe'),tmp=path.join(work,'Kapi-Setup.exe');
  const metadata=path.join(work,'Version.cs');
  fs.writeFileSync(metadata,'using System.Reflection;\n[assembly:AssemblyTitle("Kapi 2")]\n[assembly:AssemblyProduct("Kapi")]\n'+
    '[assembly:AssemblyVersion("'+version+'.0")]\n[assembly:AssemblyFileVersion("'+version+'.0")]\n');
  run(csc,[...common,'/define:MAINTENANCE','/out:'+helper,source,metadata]);
  run(csc,[...common,'/out:'+tmp,'/resource:'+zip+',Kapi.payload.zip','/resource:'+helper+',Kapi.maintenance.exe',source,metadata]);
  fs.renameSync(tmp,setup);
  const hash=createHash('sha256').update(fs.readFileSync(setup)).digest('hex');
  fs.writeFileSync(setup+'.sha256',hash+'  '+path.basename(setup)+'\n');
  console.log('SETUP='+setup+'\nSHA256='+hash);
}finally{fs.rmSync(work,{recursive:true,force:true});}
