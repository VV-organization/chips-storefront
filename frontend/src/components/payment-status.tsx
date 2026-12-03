'use client';
import Link from 'next/link';
import {useEffect,useRef,useState} from 'react';
import {useRouter} from 'next/navigation';
import {CommerceError,type Payment} from '@/lib/commerce';
import {consumeCartReturn,openCheckout,paymentLabel,readPayment} from '@/lib/checkout-payment';
import {formatMinor} from '@/lib/money';
import {useShop} from './shop-provider';

export function PaymentStatus({id}:{id:string}){
  const shop=useShop();
  return <Status key={JSON.stringify([id,shop.user?.id])} id={id}/>;
}
function Status({id}:{id:string}){
  const {csrf,sessionLoading,refreshWallet}=useShop(),router=useRouter();
  const [payment,setPayment]=useState<Payment|null>(null),[message,setMessage]=useState(''),[revision,setRevision]=useState(0),[busy,setBusy]=useState(false);
  type Action='read'|'check'|'resume';
  const nextAction=useRef<Action>('read');
  function run(action:Action){nextAction.current=action;setRevision(n=>n+1);}
  const valid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id);
  useEffect(()=>{
    if(!valid||sessionLoading)return;
    const controller=new AbortController();let timer:ReturnType<typeof setTimeout>|undefined;
    async function load(action:Action){
      setBusy(true);setMessage('');
      try{
        const p=await readPayment(id,action!=='read',csrf,controller.signal);
        if(controller.signal.aborted)return;
        if(p.id!==id)throw new Error('Invalid payment');
        setPayment(p);
        if(action==='resume'&&p.canPay&&p.paymentStatus==='checkout_pending'&&p.checkoutUrl){
          openCheckout(id,p.checkoutUrl);
        }else if(p.purpose==='wallet_topup'&&p.paymentStatus==='paid'){
          refreshWallet();
          if(consumeCartReturn(id))router.replace('/cart');
        }else if(['checkout_pending','provider_creation_pending'].includes(p.paymentStatus)||p.paymentStatus==='paid'&&['pending','not_started'].includes(p.fulfillmentStatus)){
          timer=setTimeout(()=>void load('read'),10000);
        }
      }catch(error){
        if(!controller.signal.aborted)setMessage(error instanceof CommerceError&&[401,403,404].includes(error.status)?'Платёж недоступен. Откройте ссылку в браузере, где вы его создали.':'Не удалось проверить платёж. Повторите запрос.');
      }finally{if(!controller.signal.aborted)setBusy(false);}
    }
    const action=nextAction.current;
    nextAction.current='read';
    void load(action);
    return ()=>{controller.abort();clearTimeout(timer);};
  },[valid,id,csrf,sessionLoading,revision,router,refreshWallet]);
  return <div className="page-container account-page"><div className="page-heading"><h1>Статус платежа</h1></div><section className="account-panel ym-hide-content" aria-live="polite">
    {!valid?<p>Не указан номер платежа.</p>:<>{payment?<><h2>{paymentLabel(payment.paymentStatus,payment.purpose,payment.fulfillmentStatus,payment.failureReason)}</h2><p>{formatMinor(payment.fiatAmountMinor)} ₽</p>{payment.steamLogin&&<p>Логин Steam: {payment.steamLogin}</p>}{payment.canPay&&payment.paymentStatus==='checkout_pending'&&payment.checkoutUrl&&<button className="button primary" disabled={busy||sessionLoading} onClick={()=>run('resume')}>Перейти к оплате</button>}</>:!message&&<p>Проверяем платёж…</p>}
    {message&&<p className="form-message">{message}</p>}<button className="text-link" disabled={busy||sessionLoading} onClick={()=>run('check')}>Обновить статус</button></>}
    <p><Link href="/cart" className="text-link">Вернуться в корзину</Link></p><Link href="/account?tab=transactions" className="text-link">История операций</Link>
  </section></div>;
}
