"use client";
import {useId,useRef,useState} from 'react';
import {useRouter} from 'next/navigation';
import {MotionHeading} from './motion';
import {parseAmount,chipsToRub,steamQuote,formatMinor} from '@/lib/money';
import {commitInstruction,errorText,pendingInstruction,request,type PaymentQuote} from '@/lib/commerce';
import {openCheckout,paymentContext,rememberCartReturn} from '@/lib/checkout-payment';
import {useShop} from './shop-provider';
import {Icon} from './icon';

function usePayment(kind:'top-up'|'steam-refill',returnToCart=false){
  const shop=useShop(),router=useRouter(),lock=useRef(false);
  const [busy,setBusy]=useState(false),[message,setMessage]=useState('');
  const [changedQuote,setChangedQuote]=useState<{signature:string;quote:PaymentQuote}|null>(null);
  const capability=kind==='top-up'?'walletTopUpEnabled':shop.user?'steamRefillEnabled':'guestSteamRefillEnabled';
  const available=shop.config && shop.config.paymentMethods.length>0 && shop.config.capabilities[capability];
  async function start(body:object,total:number){
    if(lock.current)return;
    setMessage('');
    if(!available){setMessage('Пополнение временно недоступно. Попробуйте позже.');return;}
    if(shop.sessionLoading){setMessage('Проверяем сессию. Повторите через несколько секунд.');return;}
    if(shop.sessionError){shop.refreshSession();setMessage('Обновляем данные сессии. Повторите через несколько секунд.');return;}
    if(kind==='top-up'&&!shop.user?.steam.connected){shop.login();return;}
    lock.current=true;setBusy(true);
    try{
      const context=await paymentContext(shop.user?{id:shop.user.id,csrf:shop.csrf}:null);
      const path=context.prefix+'/'+kind;
      const pending=pendingInstruction(context.owner,kind);
      let command=pending?.body;
      if(!pending){
        const signature=JSON.stringify(body);
        const accepted=changedQuote?.signature===signature&&Date.parse(changedQuote.quote.expiresAt)>Date.now()?changedQuote.quote:null;
        const quote=accepted??await request<PaymentQuote>(path+'/quotes',body,{csrf:context.csrf});
        if(!quote.quoteId||!Number.isSafeInteger(quote.fiatAmountMinor)||quote.fiatAmountMinor<1||Date.parse(quote.expiresAt)<=Date.now())throw new Error('Invalid quote');
        if(!accepted&&quote.fiatAmountMinor!==total){
          setChangedQuote({signature,quote});setMessage('Итог изменился. К оплате '+formatMinor(quote.fiatAmountMinor)+' ₽. Нажмите ещё раз, чтобы подтвердить.');return;
        }
        command={quoteId:quote.quoteId,acceptedFiatMinor:quote.fiatAmountMinor};
      }
      const result=await commitInstruction<{id:string;checkoutUrl:string|null;status:string}>(context.owner,kind,path+'/sessions',command,context.csrf);
      if(returnToCart)rememberCartReturn(result.id);
      if(!pending&&result.status==='checkout_pending'&&result.checkoutUrl)openCheckout(result.id,result.checkoutUrl);
      else router.push('/payments/return?session='+encodeURIComponent(result.id));
    }catch(error){setMessage(errorText(error,'Не удалось получить результат запроса. Повторите действие, чтобы проверить платёж.'));}
    finally{lock.current=false;setBusy(false);}
  }
  const clear=()=>{setChangedQuote(null);setMessage('');};
  return {start,message,setMessage,busy,clear,unavailable:available===false};
}

export function BalanceForm({initialAmount='1 000',returnToCart=false}:{initialAmount?:string;returnToCart?:boolean}){
  const shop=useShop(),id=useId();
  const [amount,setAmount]=useState(initialAmount),payment=usePayment('top-up',returnToCart);
  const minor=parseAmount(amount,10);
  const minimum=shop.config?.walletTopUp.minimumCoinMinor??1700;
  const methods=shop.config?.paymentMethods??[];
  const methodLabel=!shop.config?'—'
    :payment.unavailable?'Нет доступных способов оплаты'
    :methods.length===1?(methods[0]==='sbp'?'СБП':'Банковская карта')
    :'Банковская карта или СБП';
  function select(value:string){setAmount(value);payment.clear();}
  return <form onSubmit={e=>{
    e.preventDefault();
    if(minor===null||minor<minimum){payment.setMessage('Минимальное пополнение — '+formatMinor(minimum)+' Chips (10 ₽).');return;}
    if(shop.config&&minor>shop.config.walletTopUp.maximumCoinMinor){payment.setMessage('Максимальная сумма — '+formatMinor(shop.config.walletTopUp.maximumCoinMinor)+' Chips.');return;}
    void payment.start({coinAmountMinor:minor},chipsToRub(minor));
  }}>
    <div className="topup-form-body"><div className="topup-amount"><label className="field-label" htmlFor={id}>Сколько Chips зачислить</label><div className="money-input"><input id={id} value={amount} disabled={payment.busy} inputMode="decimal" maxLength={16} onChange={e=>select(e.target.value)} required/><span>Chips</span></div></div>
    <div className="amount-presets">{[500,1000,2500,5000].map(n=><button disabled={payment.busy} type="button" key={n} className={minor===n*100?'selected':''} onClick={()=>select(String(n))}>{n.toLocaleString('ru-RU')}</button>)}</div>
    <div className="payment-choice topup-options"><p>{methodLabel}</p></div></div>
    <div className="topup-total"><span>К оплате</span><strong>{minor===null?'—':formatMinor(chipsToRub(minor))} ₽</strong></div>
    <div className="topup-form-action"><button className="button primary full" type="submit" disabled={payment.busy}>{payment.busy?'Готовим платёж…':'Пополнить баланс'}{payment.unavailable?' — недоступно':<Icon name="arrow"/>}</button>{payment.message&&<p className="form-message" role="status">{payment.message}</p>}</div>
  </form>;
}

export function SteamForm(){
  const shop=useShop(),id=useId(),payment=usePayment('steam-refill');
  const [amount,setAmount]=useState('1 000'),[login,setLogin]=useState(''),[contact,setContact]=useState<string|null>(null);
  const email=contact??shop.user?.email?.address??'';
  const minor=parseAmount(amount),quote=minor===null?null:steamQuote(minor);
  function select(value:string){setAmount(value);payment.clear();}
  return <form onSubmit={e=>{
    e.preventDefault();
    if(!minor||!quote||minor<5000||minor>943300||minor%100!==0){payment.setMessage('Укажите от 50 до 9 433 целых рублей.');return;}
    if(!/^[a-zA-Z0-9_-]{3,64}$/.test(login.trim())||/^\d{17}$/.test(login.trim())){payment.setMessage('Укажите логин, которым вы входите в Steam.');return;}
    void payment.start({steamLogin:login.trim(),amountRub:minor/100,email:email.trim()},quote.total);
  }}>
    <div className="topup-form-body"><div className="steam-fields"><div><label className="field-label" htmlFor={id+'amount'}>На баланс Steam</label><div className="money-input"><input id={id+'amount'} disabled={payment.busy} value={amount} inputMode="numeric" maxLength={12} onChange={e=>select(e.target.value)} required/><span>₽</span></div></div>
    <div><label className="field-label" htmlFor={id+'steam'}>Логин Steam</label><input className="text-input ym-disable-keys" id={id+'steam'} value={login} autoComplete="off" disabled={payment.busy} maxLength={64} placeholder="steam_login" onChange={e=>{payment.clear();setLogin(e.target.value);}} required/></div></div>
    <div className="amount-presets">{[500,1000,2000,5000].map(n=><button type="button" disabled={payment.busy} key={n} className={minor===n*100?'selected':''} onClick={()=>select(String(n))}>{n.toLocaleString('ru-RU')} ₽</button>)}</div>
    <div className="topup-options"><label className="field-label" htmlFor={id+'email'}>Почта для чека</label><input className="text-input ym-disable-keys" id={id+'email'} type="email" autoComplete="email" disabled={payment.busy} required maxLength={254} value={email} onChange={e=>{payment.clear();setContact(e.target.value);}}/>
    <dl className="steam-summary"><div><dt>На Steam</dt><dd>{quote?formatMinor(quote.amount):'—'} ₽</dd></div><div><dt>Комиссия <span className="pink">5%</span></dt><dd>{quote?formatMinor(quote.fee):'—'} ₽</dd></div></dl></div></div>
    <div className="topup-total"><span>К оплате</span><strong>{quote?formatMinor(quote.total):'—'} ₽</strong></div>
    <div className="topup-form-action"><button className="button primary full" disabled={payment.busy} type="submit">{payment.busy?'Готовим платёж…':'Пополнить Steam'}{payment.unavailable?' — недоступно':<Icon name="arrow"/>}</button>{payment.message&&<p className="form-message" role="status">{payment.message}</p>}</div>
  </form>;
}
export function Topups(){
  return <section className="section topup-section" id="topups" aria-labelledby="topup-heading"><div className="section-heading"><div><MotionHeading as="h2" id="topup-heading">Баланс для следующего хода</MotionHeading></div><p>На новую игру или новый скин. Выбери, что пополнить.</p></div><div className="topup-grid"><article className="topup-panel steam-panel" id="steam"><div className="topup-title"><Icon name="steam" size={24}/></div><h3>Steam<span>↗</span></h3><p className="muted">Зачисление на аккаунт Steam.</p><SteamForm/></article><article className="topup-panel" id="balance"><div className="topup-title"><Icon name="wallet" size={24}/></div><h3>Chips<span>↗</span></h3><p className="muted">Для оплаты предметов в каталоге.<br/>1 ₽ = 1,7 Chips.</p><BalanceForm/></article></div></section>;
}
