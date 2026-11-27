'use client';
import Link from 'next/link';
import {useEffect,useState} from 'react';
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
  const valid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id);
  useEffect(()=>{
    if(!valid||sessionLoading)return;
    const controller=new AbortController();let timer:ReturnType<typeof setTimeout>|undefined;
    async function load(check:boolean){
      setBusy(true);setMessage('');
      try{
        const p=await readPayment(id,check,csrf,controller.signal);
        if(controller.signal.aborted)return;
        if(p.id!==id)throw new Error('Invalid payment');
        setPayment(p);
        if(p.purpose==='wallet_topup'&&p.paymentStatus==='paid'){
          refreshWallet();
          if(consumeCartReturn(id))router.replace('/cart');
        }else if(['checkout_pending','provider_creation_pending'].includes(p.paymentStatus)||p.paymentStatus==='paid'&&['pending','not_started'].includes(p.fulfillmentStatus)){
          timer=setTimeout(()=>void load(false),10000);
        }
      }catch(error){
        if(!controller.signal.aborted)setMessage(error instanceof CommerceError&&[401,403,404].includes(error.status)?'Платёж недоступен. Откройте ссылку в браузере, где вы его создали.':'Не удалось проверить платёж. Повторите запрос.');
      }finally{if(!controller.signal.aborted)setBusy(false);}
    }
    void load(revision>0);
    return ()=>{controller.abort();clearTimeout(timer);};
  },[valid,id,csrf,sessionLoading,revision,router,refreshWallet]);
  async function resume(){
    setBusy(true);setMessage('');
    try{
      const current=await readPayment(id,true,csrf);
      if(current.id!==id)throw new Error('Invalid payment');
      setPayment(current);
      if(current.canPay&&current.paymentStatus==='checkout_pending'&&current.checkoutUrl)openCheckout(id,current.checkoutUrl);
      else setRevision(n=>n+1);
    }catch{setMessage('Не удалось проверить возможность оплаты. Повторите запрос.');}
    finally{setBusy(false);}
  }
  return <div className="page-container account-page"><div className="page-heading"><h1>Статус платежа</h1></div><section className="account-panel" aria-live="polite">
    {!valid?<p>Не указан номер платежа.</p>:<>{payment?<><h2>{paymentLabel(payment.paymentStatus,payment.purpose,payment.fulfillmentStatus,payment.failureReason)}</h2><p>{formatMinor(payment.fiatAmountMinor)} ₽</p>{payment.steamLogin&&<p>Логин Steam: {payment.steamLogin}</p>}{payment.canPay&&payment.paymentStatus==='checkout_pending'&&payment.checkoutUrl&&<button className="button primary" disabled={busy} onClick={()=>void resume()}>Перейти к оплате</button>}</>:!message&&<p>Проверяем платёж…</p>}
    {message&&<p className="form-message">{message}</p>}<button className="text-link" disabled={busy||sessionLoading} onClick={()=>setRevision(n=>n+1)}>Обновить статус</button></>}
    <p><Link href="/cart" className="text-link">Вернуться в корзину</Link></p><Link href="/account?tab=transactions" className="text-link">История операций</Link>
  </section></div>;
}
