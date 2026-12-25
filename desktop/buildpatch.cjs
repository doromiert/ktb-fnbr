// Read the unencrypted Windows BuildPatch manifest and chunk formats. All
// network locations come from the packaged catalog or its Epic mirror list.
// Field reference: https://dev.epicgames.com/documentation/en-us/unreal-engine/API/Runtime/BuildPatchServices/BuildPatchServices__EFeatureLeve-
const {createHash}=require('node:crypto')
const {inflateSync}=require('node:zlib')
const {safeEntry}=require('./native-install.cjs')

const digest=(type,data)=>createHash(type).update(data).digest('hex')
const epic='https://download.epicgames.com/Builds/Fortnite/CloudDir/'
const hex=(n,pad)=>n.toString(16).padStart(pad,'0').toUpperCase()
function guid(data,pos){
 return hex(data.readUInt32LE(pos),8)+hex(data.readUInt32LE(pos+4),8)+
  hex(data.readUInt32LE(pos+8),8)+hex(data.readUInt32LE(pos+12),8)
}
function check(ok,what='manifest'){
 if(!ok)throw Error('Invalid BuildPatch '+what+'.')
}
function reader(data){
 let i=0,end=data.length
 function take(size){
  check(Number.isSafeInteger(size)&&size>=0&&i+size<=end)
  i+=size
  return i-size
 }
 const uint=()=>data.readUInt32LE(take(4))
 function count(limit){
  const n=uint()
  check(n<=limit)
  return n
 }
 function text(){
  const n=data.readInt32LE(take(4))
  if(n===0)return ''
  const wide=n<0,bytes=wide?-2*n:n
  check(bytes<=8192)
  const start=take(bytes),out=data.toString(wide?'utf16le':'utf8',start,i)
  check(out.endsWith('\0')&&!out.slice(0,-1).includes('\0'))
  return out.slice(0,-1)
 }
 function section(){
  const start=i,size=uint()
  check(size>=5&&start+size<=data.length)
  end=start+size
  return data[take(1)]
 }
 function finish(){i=end;end=data.length}
 return {count,section,finish,take,text,uint}
}

function parseManifest(raw,b){
 check(raw.length>=41&&raw.length<=64*1024**2&&raw.readUInt32LE(0)===0x44bec00c,'header')
 const header=raw.readUInt32LE(4),size=raw.readUInt32LE(8),stored=raw.readUInt32LE(12)
 const flags=raw[36],version=raw.readUInt32LE(37)
 check(header===41&&size>0&&size<=96*1024**2&&stored+header===raw.length&&
  (flags===0||flags===1)&&[17,21].includes(version),'format')
 const body=raw.subarray(header)
 const data=flags?inflateSync(body,{maxOutputLength:size}):body
 check(data.length===size&&digest('sha1',data)===raw.toString('hex',16,36),'payload')
 const {count,section,finish,take,text,uint}=reader(data)
 check(section()<=2&&uint()===version&&data[take(1)]===0)
 uint() // product ID
 const product=text(),build=text()
 check(product==='FortniteReleaseBuilds'&&build==='++Fortnite+Release-'+b.v+'-CL-'+b.id+'-Windows','build identity')
 finish()
 check(section()===0,'chunk table')
 const n=count(500000),ids=take(16*n),hashes=take(8*n),digests=take(20*n)
 const groups=take(n),windows=take(4*n),lengths=take(8*n)
 const lookup=new Map()
 for(let i=0;i<n;i++){
  const id=guid(data,ids+i*16),hash=hex(data.readBigUInt64LE(hashes+8*i),16)
  const sha=data.toString('hex',digests+i*20,digests+i*20+20)
  const group=data[groups+i],window=data.readUInt32LE(windows+i*4)
  const length=Number(data.readBigUInt64LE(lengths+8*i))
  check(!lookup.has(id)&&group<100&&window>0&&window<=16*1024**2&&length>=41&&length<=window+65536,'chunk entry')
  lookup.set(id,{id,hash,sha,group,window,length,parts:[]})
 }
 finish()
 check(section()<=2,'file table')
 const num=count(30000),files=[],names=new Set()
 for(let i=0;i<num;i++){
  const name=text().replaceAll('\\','/'),key=name.toLowerCase()
  check(name.length<=1024&&safeEntry(name)&&!/[?*"<>|]/.test(name)&&!names.has(key)&&key!=='.chapter1-managed','file path')
  names.add(key)
  files.push({name,size:0})
 }
 for(let i=0;i<num;i++)check(!text(),'symbolic link')
 for(const file of files){
  const at=take(20)
  file.sha=data.toString('hex',at,at+20)
 }
 take(num) // file flags
 for(let i=0;i<num;i++)for(let j=count(512);j>0;j--)text() // install tags, keep the full build
 const chunks=[]
 let expanded=0,download=0
 for(const file of files){
  for(let j=count(1000000);j>0;j--){
   check(uint()===28,'part layout')
   const chunk=lookup.get(guid(data,take(16))),offset=uint(),length=uint()
   check(chunk&&length>0&&offset+length<=chunk.window,'file part')
   if(!chunk.parts.length){chunks.push(chunk);download+=chunk.length}
   chunk.parts.push({file,offset,length,position:file.size})
   file.size+=length
  }
  expanded+=file.size
 }
 check(files.some(f=>f.name==='FortniteGame/Binaries/Win64/FortniteClient-Win64-Shipping.exe'&&f.size)&&
  files.some(f=>f.name.startsWith('Engine/')&&f.size),'Windows game layout')
 check(Number.isSafeInteger(expanded)&&Number.isSafeInteger(download)&&download&&expanded,'sizes')
 return {files,chunks,expanded,download}
}

function chunkURL(c){
 return epic+'ChunksV4/'+String(c.group).padStart(2,'0')+'/'+c.hash+'_'+c.id+'.chunk'
}
function unpackChunk(raw,c){
 // A newer CDN container can have a different header length. Verify its
 // declared payload size, identity and uncompressed bytes independently.
 check(raw.length<=c.window+65536&&raw.length>=41&&raw.readUInt32LE(0)===0xb1fe3aa2,'chunk header')
 const version=raw.readUInt32LE(4),header=raw.readUInt32LE(8),size=raw.readUInt32LE(12),flags=raw[40]
 check(header===[0,41,62,66][version]&&version>0&&size+header===raw.length&&
  guid(raw,16)===c.id&&hex(raw.readBigUInt64LE(32),16)===c.hash&&flags<=1,'chunk identity')
 if(version===3)check(raw.readUInt32LE(62)===c.window,'chunk size')
 const body=raw.subarray(header)
 const data=flags?inflateSync(body,{maxOutputLength:c.window}):body
 check(data.length===c.window&&digest('sha1',data)===c.sha,'chunk checksum')
 return data
}

module.exports={parseManifest,chunkURL,unpackChunk,digest}
