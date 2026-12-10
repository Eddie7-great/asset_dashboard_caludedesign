// 화면 검수용 예시 데이터 — 진짜 가족 자산이 아니다(지어낸 숫자). 검수 캡처에서만 쓴다.
// 보유 12종목(소유주 4명·자산군 4개·KRW/USD)·현금 흐름 6달·순자산 60일·목표 3개·실현손익 2건·고정비 2건.
const A=(o,grp,broker,acc,name,tkr,cur,qty,avgP,curP,prevP,x)=>Object.assign({owner:o,grp,broker,acc,name,tkr,cur,qty,avgP,curP,prevP,splitCheckedAt:'2026-11-01'},x||{});
const assets=[
 A('본인','주식','삼성','ISA','삼성전자','005930','KRW',120,61000,71300,70800,{dca:true,dcaCycle:'매월',dcaDay:10,dcaAmt:300000}),
 A('본인','주식','토스증권','일반','Apple','AAPL','USD',30,180,232,230),
 A('본인','주식','토스증권','일반','NVIDIA','NVDA','USD',40,95,182,185,{dca:true,dcaCycle:'매일',dcaAmt:20,dcaCur:'USD'}),
 A('본인','주식','삼성','연금저축','TIGER 미국S&P500','360750','KRW',300,15800,22400,22300),
 A('아내','주식','키움','일반','KODEX 200','069500','KRW',200,33000,38500,38200),
 A('아내','주식','키움','ISA','SCHD','SCHD','USD',150,26,28.1,28.3),
 A('자녀1','주식','미래에셋','증여','TIGER 미국나스닥100','133690','KRW',40,98000,141000,140200),
 A('아버지','주식','NH','일반','SK하이닉스','000660','KRW',15,120000,212000,215000),
 A('본인','가상화폐','업비트','일반','비트코인','BTC','USD',0.12,52000,91000,92500),
 A('본인','금','KRX','일반','금 99.99','GOLD','KRW',3,380000,560000,558000,{unit:'돈'}),
 A('본인','현금','하나','일반','원화 예수금','KRW','KRW',8000000,1,1),
 A('아내','현금','키움','일반','달러 예수금','USD','USD',1200,1,1)];
const cf=[];const d=(y,m,dd)=>`${y}-${String(m).padStart(2,'0')}-${String(dd).padStart(2,'0')}`;
for(const m of [6,7,8,9,10,11]){const y=2026;const R=(o,t,c,desc,a,dd)=>cf.push({date:d(y,m,dd),type:t,cat:c,desc,amt:a,owner:o});
 R('본인','수입','급여','월급',4200000,25);R('본인','수입','배당금','배당 입금',m%3===0?420000:150000,15);R('아내','수입','급여','월급',3800000,25);
 R('본인','지출','주거/통신','관리비·통신',1200000,10);R('본인','지출','식비','장보기·외식',850000,20);R('본인','지출','대출납입금','주택담보대출',800000,5);
 R('본인','지출','교육','학습지',450000,12);R('본인','지출','문화/생활','여가',350000,22);R('본인','지출','저축/투자','적금·투자',1000000,26);
 cf.push({date:d(y,m,27),type:'수입',cat:'부부 송금',desc:'아내 → 본인 남은 돈',amt:1500000,owner:'본인',xferMonth:`${y}-${String(m).padStart(2,'0')}`,xferRole:'in'});}
const nw=[];for(let i=60;i>=1;i--){const dt=new Date(Date.UTC(2026,10,26-i));const k=d(dt.getUTCFullYear(),dt.getUTCMonth()+1,dt.getUTCDate());const v=8.36e7-i*90000+Math.sin(i/4)*1.1e6;nw.push({date:k,schemaV:2,portfolio:Math.round(v),total:Math.round(v),portfolioByOwner:{'본인':Math.round(v*.66),'아내':Math.round(v*.2),'자녀1':Math.round(v*.04),'아버지':Math.round(v*.1)}});}
const goals=[{id:1,name:'비상금',targetAmount:15000000,targetDate:'2027-06-01',linkClass:'cash'},{id:2,name:'자녀 대학 자금',targetAmount:80000000,targetDate:'2034-03-01',linkClass:'investment'},{id:3,name:'은퇴 자금',targetAmount:500000000,targetDate:'2045-01-01',linkClass:'investment'}];
const pl=[{id:1,month:'2026-03',owner:'본인',category:'foreign',account:'general',amt:1800000,memo:'AAPL 일부'},{id:2,month:'2026-08',owner:'본인',category:'domestic',account:'general',amt:-300000,memo:'삼성전자'}];
const ext={cfData:cf,autoTransferData:[],netWorthHistory:nw,monthlyPLData:pl,goalData:goals,cfDeletedKeys:[],cashTargetMonths:6};
const at=[{id:'at1',owner:'본인',type:'지출',cat:'주거/통신',desc:'통신비',amt:120000,cycle:'monthly',dayOfMonth:15,isFixedCost:true,startMonth:'2026-01'},{id:'at2',owner:'본인',type:'지출',cat:'보험',desc:'실손보험',amt:180000,cycle:'monthly',dayOfMonth:20,isFixedCost:true,startMonth:'2026-01'}];
ext.autoTransferData=at;

function walk(n,seed,drift,vol){let s=seed,v=0;const o=[];for(let i=0;i<n;i++){s=(s*9301+49297)%233280;v+=drift+(s/233280-.5)*vol;o.push(+v.toFixed(2));}return o.map(x=>+(x-o[0]).toFixed(2));}
const N=250,labels=[];{const st=new Date(Date.UTC(2025,11,2));for(let i=0;labels.length<N;i++){const dt=new Date(st.getTime()+i*864e5);const w=dt.getUTCDay();if(w===0||w===6)continue;labels.push(`${String(dt.getUTCMonth()+1).padStart(2,'0')}/${String(dt.getUTCDate()).padStart(2,'0')}`);}}
let seedN=7;
export const benchFor=(url)=>{seedN+=13;return {success:true,benchmark:{'1Y':{labels,sp500:walk(N,3,.06,1.6),kospi:walk(N,11,.04,1.9),portfolio:walk(N,seedN,.08+(seedN%5)*.02,2.2)}}};};
const DIV={MSFT:{dps:3.3,yld:.8,cycle:'분기',months:[2,5,8,11],cur:'USD'},KO:{dps:2.0,yld:2.9,cycle:'분기',months:[3,6,9,11],cur:'USD'},O:{dps:3.2,yld:5.6,cycle:'월',months:[0,1,2,3,4,5,6,7,8,9,10,11],cur:'USD'},JPM:{dps:5.6,yld:2.3,cycle:'분기',months:[0,3,6,9],cur:'USD'},'105560':{dps:3200,yld:3.6,cycle:'분기',months:[1,4,7,10],cur:'KRW'},'005380':{dps:12000,yld:5.2,cycle:'분기',months:[3,6,9,11],cur:'KRW'},'458730':{dps:420,yld:3.7,cycle:'월',months:[0,1,2,3,4,5,6,7,8,9,10,11],cur:'KRW'},'005935':{dps:1446,yld:2.5,cycle:'분기',months:[3,4,7,10],cur:'KRW'},'033780':{dps:5200,yld:4.3,cycle:'반기',months:[3,7],cur:'KRW'},'015760':{dps:1200,yld:5.0,cycle:'연',months:[3],cur:'KRW'},'005930':{dps:1444,yld:2.0,cycle:'분기',months:[4,5,8,11],cur:'KRW'},AAPL:{dps:1.04,yld:.45,cycle:'분기',months:[2,5,8,11],cur:'USD'},NVDA:{dps:.04,yld:.02,cycle:'분기',months:[1,4,7,10],cur:'USD'},'360750':{dps:260,yld:1.2,cycle:'분기',months:[1,4,7,10],cur:'KRW'},'069500':{dps:780,yld:2.0,cycle:'분기',months:[2,5,8,11],cur:'KRW'},SCHD:{dps:1.03,yld:3.7,cycle:'분기',months:[3,6,9,12],cur:'USD'},'133690':{dps:350,yld:.25,cycle:'분기',months:[1,4,7,10],cur:'KRW'},'000660':{dps:1500,yld:.7,cycle:'분기',months:[2,5,8,11],cur:'KRW'}};
export const divFor=(tk)=>{const result={};const v=[];for(const t of tk){const k=t.replace(/\.(KS|KQ)$/,'');v.push(t);if(DIV[k])result[t]=DIV[k];}return {success:true,result,verifiedTickers:v};};
export { assets, ext };
