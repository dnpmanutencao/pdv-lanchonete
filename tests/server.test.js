process.env.TZ='America/Sao_Paulo';
const fs=require('fs'), vm=require('vm'), crypto=require('crypto');
const src=fs.readFileSync(require('path').join(__dirname,'..','apps-script','Code.gs'),'utf8');
// ---------- mocks ----------
function mkSheet(name){ const s={name,data:[],maxRows:1000,
  getName(){return name}, getLastRow(){ let n=this.data.length; while(n>0 && this.data[n-1].every(c=>c===''||c==null)) n--; return n; },
  getLastColumn(){ return this.data.reduce((m,r)=>Math.max(m, r.reduce((k,c,i)=> (c!==''&&c!=null)? i+1:k,0)),0); },
  getMaxRows(){return this.maxRows}, insertRowsAfter(a,n){this.maxRows+=n}, deleteRow(r){ this.data.splice(r-1,1); },
  getRange(r,c,nr=1,nc=1){ const sh=this; return { getValues(){ const out=[]; for(let i=0;i<nr;i++){ const row=[]; for(let j=0;j<nc;j++){ const v=(sh.data[r-1+i]||[])[c-1+j]; row.push(v===undefined?'':v);} out.push(row);} return out; },
    setValues(v){ if(r-1+nr>sh.maxRows) throw new Error('out of bounds'); for(let i=0;i<v.length;i++){ sh.data[r-1+i]=sh.data[r-1+i]||[]; for(let j=0;j<v[i].length;j++){ let x=v[i][j]; if(typeof x==='string'&&x.startsWith("'")) x=x.slice(1); sh.data[r-1+i][c-1+j]=x; } } return this; },
    setFontWeight(){return this}, setBackground(){return this}, setNumberFormat(){return this},
    createTextFinder(val){ return { matchEntireCell(){return this}, findNext(){ for(let i=0;i<nr;i++){ const x=(sh.data[r-1+i]||[])[c-1]; if(String(x)===String(val)) return {getRow:()=>r+i}; } return null; } }; },
    clearContent(){ for(let i=0;i<nr;i++) if(sh.data[r-1+i]) for(let j=0;j<nc;j++) sh.data[r-1+i][c-1+j]=''; return this; } }; },
  getDataRange(){ return this.getRange(1,1,Math.max(1,this.getLastRow()),Math.max(1,this.getLastColumn())); },
  setFrozenRows(){}, getProtections(){return []}, protect(){ return {setDescription(){return {setWarningOnly(){}}}}; } }; return s; }
const ss={ sheets:[mkSheet('Página1')], getSheetByName(n){return this.sheets.find(s=>s.name===n)||null}, insertSheet(n){const s=mkSheet(n); this.sheets.push(s); return s;}, getSheets(){return this.sheets}, deleteSheet(s){this.sheets=this.sheets.filter(x=>x!==s)}, getId(){return 'SS1'}, getName(){return 'Vai um Café'} };
const cache=new Map(); const props=new Map();
const pad=n=>String(n).padStart(2,'0');
const ctx={ console,
  SpreadsheetApp:{ getActive:()=>ss, ProtectionType:{SHEET:'SHEET'}, openById:()=>ss },
  Utilities:{ formatDate(d,tz,f){ const Y=d.getFullYear(),M=pad(d.getMonth()+1),D=pad(d.getDate()),h=pad(d.getHours()),m=pad(d.getMinutes()),s=pad(d.getSeconds()); return f.replace("yyyy",Y).replace("MM",M).replace("dd",D).replace("'T'","T").replace("HH",h).replace("mm",m).replace("ss",s); },
    parseDate(str){ return new Date(str); }, getUuid:()=>crypto.randomUUID(),
    computeDigest(a,s){ return [...crypto.createHash('sha256').update(s).digest()].map(b=>b>127?b-256:b); },
    base64Decode:(b)=>[...Buffer.from(b,'base64')], newBlob:(b,m,n)=>({b,m,n}), DigestAlgorithm:{SHA_256:1}, Charset:{UTF_8:1} },
  CacheService:{ getScriptCache:()=>({ get:k=>cache.has(k)?cache.get(k):null, put:(k,v)=>cache.set(k,v), remove:k=>cache.delete(k) }) },
  LockService:{ getScriptLock:()=>({ tryLock:()=>true, releaseLock(){} }) },
  PropertiesService:{ getScriptProperties:()=>({ getProperty:k=>props.get(k)||null, setProperty:(k,v)=>props.set(k,v) }) },
  Session:{ getEffectiveUser:()=>({ getEmail:()=>'Dono@gmail.com' }) },
  UrlFetchApp:{ fetch(url){ const t=decodeURIComponent(url.split('id_token=')[1]); const [k,email]=t.split(':'); const ok=k==='tok'; return { getResponseCode:()=>ok?200:400, getContentText:()=>JSON.stringify({aud:'292400696874-1skdmsr1a6cup6eabvt26ms0v72robi6.apps.googleusercontent.com', email, email_verified:'true', exp: String(Math.floor(Date.now()/1000)+3600), name: email.split('@')[0]}) }; } },
  ContentService:{ createTextOutput:(s)=>({ s, setMimeType(){return this} }), MimeType:{JSON:'json'} },
  ScriptApp:{ getProjectTriggers:()=>[], newTrigger:()=>{ const c={timeBased:()=>c,everyDays:()=>c,atHour:()=>c,inTimezone:()=>c,onWeekDay:()=>c,create:()=>c}; return c; }, WeekDay:{SUNDAY:0}, deleteTrigger(){} },
  DriveApp:{ Access:{ANYONE_WITH_LINK:'A'}, Permission:{VIEW:'V'}, trashed:[], getFileById:(id)=>({setTrashed:()=>ctx.DriveApp.trashed.push(id)}), getFoldersByName:()=>({hasNext:()=>false}), createFolder:(n)=>({ createFile:(b)=>({getUrl:()=>'https://drive/'+b.n, getId:()=>'F'+b.n.length+Math.random().toString(36).slice(2,6), setSharing:()=>{}}), getFiles:()=>({hasNext:()=>false}) }) },
  Logger:{ log(){} }
};
vm.createContext(ctx); vm.runInContext(src, ctx); const DBX=vm.runInContext("DB",ctx); Object.defineProperty(ctx,"DB",{get:()=>DBX});
const call=(action,payload,token,idem)=>JSON.parse(ctx.doPost({postData:{contents:JSON.stringify({action,payload,token,idem})}}).s);
let fails=0; const check=(name,cond,info)=>{ console.log((cond?'PASS':'FAIL')+' - '+name+(cond?'':' :: '+JSON.stringify(info))); if(!cond) fails++; };
// ---------- cenário ----------
const PW=ctx.instalar();
check('instalação cria abas', ['Config','Usuarios','Clientes','Vendas','Pagamentos','Auditoria'].every(n=>ss.getSheetByName(n)) && !ss.getSheetByName('Página1'));
let r=call('login',{usuario:'suporte',senha:PW}); const adm=r.token; check('login suporte = admin com troca obrigatória', r.ok && r.user.perfil==='admin' && r.user.trocarSenha && r.data===null, r);
r=call('bootstrap',{},adm); check('bloqueia uso antes de trocar a senha', !r.ok && r.codigo==='TROCAR_SENHA', r);
r=call('alterarSenha',{atual:PW,nova:'Cafe@2026'},adm); check('troca de senha', r.ok && !r.user.trocarSenha, r);
r=call('login',{usuario:'ana',senha:'x'}); check('usuário inexistente recusado', !r.ok && r.codigo==='SESSAO', r);
for(let i=0;i<5;i++) r=call('login',{usuario:'suporte',senha:'errada'}); r=call('login',{usuario:'suporte',senha:'Cafe@2026'}); check('bloqueio após 5 senhas erradas', !r.ok && /bloqueado/.test(r.erro), r);
ctx.DB._c={}; ctx.DB._h={}; const su=ctx.DB.find('Usuarios','email','suporte'); su.bloqueadoAte=''; ctx.DB.update('Usuarios',su);
r=call('salvarUsuario',{usuario:{email:'ana',nome:'Ana',perfil:'funcionario',senha:'ana123'}},adm); check('novo usuário é sempre ADM (perfil único)', r.ok && r.patch.Usuarios[0].perfil==='admin', r);
ctx.DB._c={}; ctx.DB._h={}; const anaU=ctx.DB.find('Usuarios','email','ana'); anaU.perfil='funcionario'; ctx.DB.update('Usuarios',anaU); call('salvarConfig',{valores:{controlarEstoque:'true',vencimentoRegra:'dias'}},adm);
r=call('login',{usuario:'ana',senha:'ana123'}); const fun=r.token; check('funcionária entra (troca pedida)', r.ok && r.user.perfil==='funcionario' && r.user.trocarSenha, r);
r=call('alterarSenha',{atual:'ana123',nova:'ana4567'},fun); check('funcionária troca senha', r.ok, r);
check('senha não fica em texto', !JSON.stringify(ss.getSheetByName('Usuarios').data).includes('ana4567'));
r=call('redefinirSenha',{email:'ana'},adm); check('admin redefine senha (temporária)', r.ok && r.senhaTemporaria.length===10, r);
const tmp=r.senhaTemporaria; r=call('login',{usuario:'ana',senha:tmp}); const fun2=r.token; call('alterarSenha',{atual:tmp,nova:'ana9999'},fun2);
check('funcionária não recebe custos', call('bootstrap',{},fun).data.Produtos.every(p=>p.custo===''));
r=call('salvarProduto',{produto:{nome:'Café',preco:5,tipo:'revenda',custo:1.2,estoque:100}},fun); check('funcionária NÃO acessa função de admin (produto)', !r.ok && r.codigo==='PERMISSAO', r);
r=call('salvarProduto',{produto:{nome:'Café expresso',preco:5,tipo:'revenda',custo:1.2,estoque:100,estoqueMin:5}},adm); const cafe=r.produto; check('admin cadastra produto', r.ok);
r=call('salvarProduto',{produto:{nome:'Pão de queijo',preco:4,tipo:'revenda',custo:1,estoque:3}},adm); const pao=r.produto;
r=call('salvarCliente',{cliente:{nome:'João da Silva',apelido:'Joãozinho',telefone:'(15) 99999-1111'}},fun); const joao=r.cliente; check('funcionária cadastra cliente', r.ok && joao.telefone==='15999991111', r);
r=call('salvarCliente',{cliente:{nome:'joao da silva',telefone:''}},fun); check('alerta de cadastro duplicado', !r.ok && r.codigo==='CONFIRMAR' && r.extra.lista.length===1, r);
r=call('salvarCliente',{cliente:{nome:'Maria',cpf:'123.456.789-00'}},fun); check('CPF inválido recusado', !r.ok, r);
r=call('salvarCliente',{cliente:{id:joao.id,nome:'João da Silva',limite:50,prazoDias:30}},adm); check('admin define limite', r.ok && r.cliente.limite===50, r);
r=call('registrarVenda',{forma:'fiado',clienteId:joao.id,itens:[{produtoId:cafe.id,quantidade:2},{produtoId:pao.id,quantidade:3}]},fun,'K1'); const v1=r.venda;
check('lança fiado com vários produtos', r.ok && v1.total===22 && v1.operador==='ana' && v1.vencimento, r);
r=call('registrarVenda',{forma:'fiado',clienteId:joao.id,itens:[{produtoId:cafe.id,quantidade:2},{produtoId:pao.id,quantidade:3}]},fun,'K1'); check('mesma chave não duplica (queda de internet)', r.ok && ss.getSheetByName('Vendas').getLastRow()===2, r);
[...cache.keys()].filter(k=>k.startsWith('idem:')).forEach(k=>cache.delete(k)); r=call('registrarVenda',{forma:'fiado',clienteId:joao.id,itens:[{produtoId:cafe.id,quantidade:2}]},fun,'K1'); check('mesma chave não duplica mesmo após 6h (busca na planilha)', r.ok && r.duplicado && ss.getSheetByName('Vendas').getLastRow()===2, r);
r=call('salvarProduto',{produto:{id:cafe.id,nome:'Café expresso',preco:6,tipo:'revenda',custo:1.2,estoqueMin:5}},adm); check('preço alterado', r.ok);
ctx.DB._c={}; ctx.DB._h={}; const its=ctx.DB.rows('Itens').filter(i=>i.vendaId===v1.id);
check('venda antiga mantém preço original', its.find(i=>i.produtoId===cafe.id).preco===5, its);
r=call('registrarVenda',{forma:'fiado',clienteId:joao.id,itens:[{produtoId:cafe.id,quantidade:6}]},adm,'K3'); const v2=r.venda; check('limite ultrapassado é só alerta (venda concluída)', r.ok && v2.total===36, r);
r=call('definirPin',{pin:'4821'},adm); check('admin define PIN', r.ok, r);
r=call('registrarVenda',{forma:'fiado',clienteId:joao.id,itens:[{produtoId:pao.id,quantidade:5}]},adm,'K4'); check('sem controle de estoque: vende sem checar quantidade', r.ok && r.patch.Produtos.length===0, r);
r=call('cancelarVenda',{id:r.venda.id,motivo:'teste sem estoque'},adm);
r=call('registrarVenda',{forma:'fiado',clienteId:joao.id,itens:[{avulso:true,descricao:'Bolo',preco:7,quantidade:1}]},fun,'K5'); check('avulso exige justificativa', !r.ok, r);
r=call('registrarPagamento',{id:'PCLIENTE123456',clienteId:joao.id,valor:20,forma:'pix'},fun,'P1'); check('usa o id gerado no aparelho', r.ok && r.pagamento.id==='PCLIENTE123456', r);
r=call('registrarPagamento',{clienteId:joao.id,valor:20,forma:'pix'},fun,'P1'); check('pagamento parcial', r.ok && r.saldo===38 && r.pagamento.operador==='ana', r);
r=call('registrarPagamento',{clienteId:joao.id,valor:20,forma:'pix'},fun,'P2'); check('pagamento igual em seguida pede confirmação', !r.ok && r.codigo==='CONFIRMAR' && r.extra.tipo==='duplicado', r);
r=call('registrarPagamento',{clienteId:joao.id,valor:20,forma:'pix'},fun,'P1'); check('reenvio da mesma operação não duplica', r.ok && ctx.DB.rows('Pagamentos').length===1, r);
r=call('registrarPagamento',{clienteId:joao.id,valor:100,forma:'dinheiro'},fun,'P3'); check('não aceita valor maior que o saldo', !r.ok, r);
r=call('registrarPagamento',{clienteId:joao.id,valor:38,forma:'dinheiro'},fun,'P4'); check('quita o saldo restante', r.ok && r.saldo===0, r);
r=call('cancelarVenda',{id:v1.id,motivo:'lançado errado'},fun); check('funcionária precisa de PIN para cancelar', !r.ok && r.codigo==='AUTORIZAR', r);
r=call('cancelarVenda',{id:v1.id,motivo:'lançado errado',autorizacao:{pin:'4821'}},fun); ctx.DB._c={}; ctx.DB._h={}; const vv=ctx.DB.find('Vendas','id',v1.id);
check('cancelamento mantém registro original no histórico', r.ok && vv && vv.status==='CANCELADA' && vv.total===22 && vv.motivoCancelamento==='lançado errado', vv);
ctx.DB._c={}; ctx.DB._h={}; check('estoque devolvido no cancelamento', ctx.DB.find('Produtos','id',pao.id).estoque===3, ctx.DB.find('Produtos','id',pao.id));
r=call('cancelarVenda',{id:v1.id,motivo:'de novo'},adm); check('não cancela duas vezes', !r.ok, r);
r=call('estornarPagamento',{id:ctx.DB.rows('Pagamentos')[0].id,motivo:'pix não caiu'},adm); check('estorno de pagamento (admin)', r.ok && r.patch.Pagamentos[0].status==='ESTORNADO', r);
r=call('bloquearCliente',{id:joao.id,bloqueado:true,motivo:'atrasos frequentes'},adm); check('bloqueio de cliente', r.ok);
r=call('registrarVenda',{forma:'fiado',clienteId:joao.id,itens:[{produtoId:cafe.id,quantidade:1}]},fun,'K9'); check('cliente bloqueado exige autorização', !r.ok && r.codigo==='AUTORIZAR', r);
r=call('registrarVenda',{forma:'dinheiro',itens:[{produtoId:cafe.id,quantidade:1}],pagamento:{recebido:10}},fun,'K10'); check('venda à vista com troco', r.ok && r.venda.troco===4 && r.venda.total===6, r);
r=call('auditoria',{},fun); check('funcionária não vê auditoria', !r.ok && r.codigo==='PERMISSAO', r);
r=call('auditoria',{},adm); const acoes=r.rows.map(x=>x.acao); check('auditoria registra operações', ['LOGIN','FIADO_LANCADO','PRECO_ALTERADO','VENDA_CANCELADA','PAGAMENTO_ESTORNADO','LOGIN_NEGADO','CLIENTE_BLOQUEADO'].every(a=>acoes.includes(a)), acoes);
r=call('bootstrap',{}, 'token-falso'); check('sessão inválida bloqueada', !r.ok && r.codigo==='SESSAO', r);
r=call('salvarUsuario',{usuario:{email:'suporte',perfil:'funcionario'}},adm); check('suporte continua administrador', (!r.ok) || r.patch.Usuarios[0].perfil==='admin', r);
r=call('salvarConfig',{valores:{formas:JSON.stringify([{id:'dinheiro',nome:'Dinheiro',tipo:'dinheiro',taxa:0},{id:'vr',nome:'Vale-refeição',tipo:'outro',taxa:3.5}])}},adm); check('formas de pagamento configuráveis', r.ok && JSON.parse(r.config.formas)[1].nome==='Vale-refeição', r);
r=call('salvarCliente',{cliente:{nome:'=HYPERLINK("x")'}},adm); ctx.DB._c={}; ctx.DB._h={}; const raw=ss.getSheetByName('Clientes').data.find(x=>String(x[1]).includes('HYPERLINK')); check('fórmula maliciosa gravada como texto', r.ok && raw && raw[1]==='=HYPERLINK("x")' , raw);
const du=(d,n)=>vm.runInContext(`diaUtilMesSeguinte('${d}',${n})`,ctx); check('5º dia útil: compra 18/12/2026 vence 08/01/2027 (1º de jan feriado)', du('2026-12-18',5)==='2027-01-08', du('2026-12-18',5)); check('5º dia útil pula Sexta-feira Santa (abr/2026)', du('2026-03-10',5)==='2026-04-08', du('2026-03-10',5));
/* Excluir cliente */
{ let q=call('salvarCliente',{cliente:{nome:'Cliente Sem Compras',telefone:'15988887777'}},adm);
  const id1=ctx.DB.rows('Clientes').find(c=>c.nome==='Cliente Sem Compras').id;
  q=call('excluirCliente',{id:id1,motivo:'cadastro duplicado'},adm);
  check('exclui cliente sem histórico (apaga a linha)', q.ok && q.removido===id1 && !ctx.DB.rows('Clientes').some(c=>c.id===id1), q);
  const comSaldo=ctx.DB.rows('Clientes').find(c=>Math.abs(ctx.saldoCliente(c.id))>0.01);
  q=call('excluirCliente',{id:comSaldo.id},adm);
  check('exclui cliente com saldo em aberto (só aviso) e registra o saldo na auditoria', q.ok && String(ctx.DB.rows('Clientes').find(c=>c.id===comSaldo.id).excluido)==='true' && ctx.DB.rows('Auditoria').some(a=>a.acao==='CLIENTE_EXCLUIDO' && /saldo em aberto/.test(a.motivo)), q);
  call('salvarCliente',{cliente:{nome:'Cliente Quitado',telefone:'15977776666'}},adm);
  const c2=ctx.DB.rows('Clientes').find(c=>c.nome==='Cliente Quitado');
  let v=call('registrarVenda',{forma:'fiado',clienteId:c2.id,confirmarExcecao:true,itens:[{produtoId:cafe.id,quantidade:1}]},adm,'KEXC');
  call('registrarPagamento',{clienteId:c2.id,valor:v.venda.total,forma:'dinheiro'},adm,'KEXP');
  const n=ctx.DB.rows('Vendas').length;
  q=call('excluirCliente',{id:c2.id,motivo:'não compra mais'},adm);
  const c3=ctx.DB.rows('Clientes').find(c=>c.id===c2.id);
  check('cliente quitado com histórico: some da lista, compras ficam', q.ok && c3 && String(c3.excluido)==='true' && ctx.DB.rows('Vendas').length===n, {q,c3});
  check('exclusão fica na auditoria', ctx.DB.rows('Auditoria').filter(a=>a.acao==='CLIENTE_EXCLUIDO').length===3);
  let pr=call('salvarProduto',{produto:{nome:'Produto Novo Sem Venda',preco:2}},adm);
  q=call('excluirProduto',{id:pr.produto.id},adm);
  check('exclui produto nunca vendido (apaga a linha)', q.ok && q.removido===pr.produto.id && !ctx.DB.rows('Produtos').some(x=>x.id===pr.produto.id), q);
  const nItens=ctx.DB.rows('Itens').length;
  q=call('excluirProduto',{id:pao.id},adm);
  const cf=ctx.DB.rows('Produtos').find(x=>x.id===pao.id);
  check('produto já vendido: fica oculto e as vendas antigas continuam', q.ok && String(cf.excluido)==='true' && String(cf.ativo)==='false' && ctx.DB.rows('Itens').length===nItens, q);
}
/* Foto de produto */
{ let q=call('salvarProduto',{produto:{nome:'Brigadeiro',preco:3,foto:{mime:'image/jpeg',base64:'AAAA'}}},adm);
  check('produto com foto', q.ok && /drive\.google\.com\/thumbnail\?id=/.test(q.produto.foto), q);
  const f1=q.produto.foto;
  q=call('salvarProduto',{produto:{id:q.produto.id,nome:'Brigadeiro',preco:3.5,removerFoto:true}},adm);
  check('remove foto e apaga do Drive', q.ok && q.produto.foto==='' && ctx.DriveApp.trashed.length===1, q);
  q=call('salvarProduto',{produto:{nome:'X',preco:1,foto:{mime:'text/html',base64:'AAAA'}}},adm);
  check('recusa arquivo que não é imagem', !q.ok, q);
}
/* WhatsApp automático */
{ const sent=[]; ctx.UrlFetchApp.fetch=(url,o)=>{ sent.push({url,body:o.payload&&JSON.parse(o.payload)}); return {getResponseCode:()=>200,getContentText:()=>'{"messages":[{"id":"x"}]}'}; };
  let q=call('salvarWhatsApp',{token:'EAAG'+'x'.repeat(40),phoneId:'123',wabaId:'456'},adm); check('salva credenciais WhatsApp', q.ok, q);
  call('salvarConfig',{valores:{waModo:'api'}},adm);
  call('salvarCliente',{cliente:{nome:'Zé Whats',telefone:'(15) 99999-1111'}},adm);
  const ze=ctx.DB.rows('Clientes').find(c=>c.nome==='Zé Whats');
  q=call('registrarVenda',{forma:'fiado',clienteId:ze.id,confirmarExcecao:true,itens:[{produtoId:cafe.id,quantidade:2}]},adm,'KWA');
  const m=sent.find(x=>x.url.includes('/123/messages'));
  check('venda envia comprovante automático', q.ok && q.wa && q.wa.ok && m && m.body.to==='5515999991111' && m.body.template.components[0].parameters.length===6, {q,sent});
  const n=sent.length; q=call('registrarVenda',{forma:'fiado',clienteId:ze.id,itens:[{produtoId:cafe.id,quantidade:2}]},adm,'KWA');
  check('reenvio da mesma venda não manda WhatsApp de novo', sent.length===n, sent.length);
  ctx.UrlFetchApp.fetch=()=>({getResponseCode:()=>400,getContentText:()=>'{"error":{"message":"Payment required"}}'});
  q=call('registrarVenda',{forma:'fiado',clienteId:ze.id,confirmarExcecao:true,itens:[{produtoId:cafe.id,quantidade:1}]},adm,'KWB');
  check('falha no WhatsApp não impede a venda', q.ok && q.venda && q.wa && !q.wa.ok && /Payment/.test(q.wa.erro), q);
  call('salvarConfig',{valores:{waModo:'manual'}},adm);
}
/* Zerar dados de teste (último teste) */
{ ctx.fazerBackup=()=>({id:'B1',nome:'Backup teste'}); const antesCfg=JSON.stringify(ctx.cfgAll());
  const r=ctx.zerarDadosDeTeste();
  check('zerar: apaga clientes, produtos, vendas, pagamentos', ctx.DB.rows('Clientes').length===0 && ctx.DB.rows('Produtos').length===0 && ctx.DB.rows('Vendas').length===0 && ctx.DB.rows('Pagamentos').length===0 && ctx.DB.rows('Itens').length===0, r);
  check('zerar: mantém só o suporte e as configurações', ctx.DB.rows('Usuarios').length===1 && ctx.DB.rows('Usuarios')[0].email==='suporte' && JSON.stringify(ctx.cfgAll())===antesCfg);
  check('zerar: auditoria registra só a limpeza', ctx.DB.rows('Auditoria').length===1 && ctx.DB.rows('Auditoria')[0].acao==='DADOS_ZERADOS');
  const lg=call('login',{usuario:'suporte',senha:'x'},null); check('zerar: suporte continua existindo', !!ctx.DB.rows('Usuarios').find(u=>u.email==='suporte'));
}
console.log(fails? `\n${fails} FALHA(S)` : '\nTODOS OS TESTES PASSARAM');
