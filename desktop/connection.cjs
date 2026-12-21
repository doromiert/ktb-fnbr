const {isIP}=require('node:net')
function saveConnection(backend,{remote,address}){
 if(!backend||typeof remote!=='boolean')throw Error('Missing backend configuration.')
 if(!remote){backend.UseRemote=false;return}
 const input=String(address||'').trim()
 const match=/^(\[[0-9a-f:]+\]|[a-z0-9.-]+)(?::([0-9]{1,5}))?$/i.exec(input)
 const host=match?.[1]
 const valid=host&&(host.startsWith('[')?isIP(host.slice(1,-1))===6:
  /^[.0-9]+$/.test(host)?isIP(host)===4:host.length<=253&&host.split('.').every(part=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(part)))
 if(!valid||(match[2]&&(+match[2]<1||+match[2]>65535)))throw Error('Use a hostname or IP address with an optional port.')
 const saved=backend.SavedRemotes??=[]
 const existing=saved.find(r=>r.Address.toLowerCase()===input.toLowerCase())
 backend.Remote=existing?{...existing}:{Name:'',Address:input}
 if(!existing)saved.push({...backend.Remote})
 backend.UseRemote=true
}
module.exports={saveConnection}
