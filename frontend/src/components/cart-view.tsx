"use client";
import {useEffect,useRef,useState} from 'react';
import {useRouter} from 'next/navigation';
import {ProductImage} from './product-image';
import {gameName,hasWear,productHref} from '@/lib/games';
import Link from 'next/link';
import {sumPrices,chipsToRub,formatMinor,inputAmount} from '@/lib/money';
import {CommerceError,commitInstruction,errorText,pendingInstruction,request,type CheckoutQuote} from '@/lib/commerce';
import {useShop} from './shop-provider';
import {ProductPrice} from './price';
import {Icon} from './icon';
import {EmptyInventory} from './empty-inventory';

export function CartView(){
  const shop=useShop();
  return <CustomerCart key={shop.user?.id??'guest'}/>;
}
function CustomerCart(){
  const shop=useShop(),router=useRouter(),lock=useRef(false);
  const [message,setMessage]=useState(''),[busy,setBusy]=useState(false);
  const [review,setReview]=useState<CheckoutQuote|null>(null);
  const owner=shop.user?.id;
  const {refreshWallet,refreshCart}=shop;
  useEffect(()=>{if(owner){refreshWallet();refreshCart();}},[owner,refreshWallet,refreshCart]);
  const currentQuote=review?.cartVersion===shop.cartVersion?review:null;
  const total=currentQuote?.totalCoinMinor??sumPrices(shop.cart.map(p=>p.priceMinor)).chips;
  const complete=shop.guestMissing.length===0&&shop.cart.every(p=>p.availability==='available');
  const missing=shop.wallet&&complete?Math.max(0,total-shop.wallet.availableCoinMinor):0;
  const topup='/account?tab=balance&returnTo=cart&amount='+encodeURIComponent(inputAmount(Math.max(1700,missing)).replace(',','.'));
  const pending=pendingInstruction(owner,'checkout');
  async function checkout(){
    if(!owner||!shop.user?.steam.connected){shop.login();return;}
    if(lock.current)return;
    lock.current=true;setBusy(true);setMessage('');
    try{
      let body=pending?.body;
      if(!pending){
        if(!shop.config?.capabilities.checkoutEnabled){setMessage('Покупка временно недоступна. Попробуйте позже.');return;}
        if(!shop.tradeConfigured){router.push('/account?trade=1&returnTo=cart');return;}
        if(!shop.canCheckout){setMessage('Проверьте наличие и цену предметов. Удалите недоступные и добавьте выбранные заново.');return;}
        const prior=currentQuote&&Date.parse(currentQuote.expiresAt)>Date.now()?currentQuote:null;
        const quote=prior??await request<CheckoutQuote>('/checkout/quotes',{cartVersion:shop.cartVersion},{csrf:shop.csrf});
        if(!quote.id||quote.cartVersion!==shop.cartVersion||!Number.isSafeInteger(quote.totalCoinMinor)||quote.totalCoinMinor<=0||Date.parse(quote.expiresAt)<=Date.now())throw new Error('Invalid checkout quote');
        if(!prior&&(quote.totalCoinMinor!==total||quote.items.some(item=>shop.cart.find(p=>p.slug===item.slug)?.priceMinor!==item.price.amountMinor))){
          setReview(quote);setMessage('Цена изменилась. Проверьте новый итог перед покупкой.');return;
        }
        body={quoteId:quote.id,cartVersion:quote.cartVersion};
      }
      await commitInstruction(owner,'checkout','/checkout/cart',body,shop.csrf);
      refreshWallet();refreshCart();router.push('/account?tab=orders');
    }catch(error){
      if(error instanceof CommerceError && error.code==='CHECKOUT_PRICE_CHANGED' && error.updatedQuote){
        setReview(error.updatedQuote);
        setMessage('Цена изменилась. Проверьте новый итог перед покупкой.');
      }else{
        setReview(null);
        setMessage(errorText(error,'Не удалось получить результат покупки. Повторите проверку.'));
      }
      refreshWallet();refreshCart();
    }
    finally{lock.current=false;setBusy(false);}
  }
  const waiting=shop.sessionLoading||(shop.cartLoading&&!shop.cart.length);
  return <div className="page-container cart-page"><div className="page-heading"><div><h1>Корзина<sup>{shop.cart.length.toString().padStart(2,'0')}</sup></h1></div><Link className="text-link" href="/catalog">Вернуться в каталог <Icon name="arrow"/></Link></div>
    {shop.retryMerge&&<p className="form-message" role="alert">Гостевая корзина сохранена. <button className="text-link" disabled={shop.cartLoading} onClick={shop.retryMerge}>Повторить перенос</button></p>}
    {shop.cartReadFailed&&<p className="form-message" role="alert">Не удалось загрузить корзину. <button className="text-link" onClick={shop.refreshCart}>Повторить</button></p>}
    {shop.sessionError?<p role="alert">{shop.sessionError} <button className="text-link" onClick={shop.refreshSession}>Повторить</button></p>:waiting?<p role="status">Загружаем корзину…</p>:
    !shop.cart.length&&!shop.guestMissing.length?(pending?<section className="account-panel"><button className="button primary" disabled={busy} onClick={()=>void checkout()}>Проверить результат покупки</button>{message&&<p role="status">{message}</p>}</section>:shop.cartReadFailed||shop.retryMerge?null:<EmptyInventory/>):
    <div className="cart-layout"><div className="cart-items"><div className="cart-stage-label"><span>ПРЕДМЕТЫ</span><span>СОСТАВ КОРЗИНЫ</span></div>
{shop.cart.map((product,index)=><article className="cart-item" key={product.id}><span className="cart-item-index">{String(index+1).padStart(2,"0")}</span><Link className="cart-image" href={productHref(product)}><ProductImage src={product.imageUrl} alt={product.name} width={240} height={180}/></Link><div className="cart-item-name"><span className="weapon-name">{product.weapon}</span><h2><Link href={productHref(product)}>{product.finish}</Link></h2><p>{gameName(product)}{product.condition?` · ${product.condition}`:""}</p>{hasWear(product)&&product.float!==null&&<span className="fine-print">Float {product.float.toFixed(6)}</span>}</div><ProductPrice product={currentQuote?{...product,priceMinor:currentQuote.items.find(item=>item.slug===product.slug)?.price.amountMinor??product.priceMinor}:product}/><button className="icon-button remove-button" aria-label={`Удалить ${product.name}`} disabled={busy||shop.cartLoading} onClick={()=>{shop.remove(product.slug??product.id);setMessage("");}}><Icon name="trash"/></button></article>)}      {shop.guestMissing.map(row=><article className="cart-item" key={row.saved.id}><div className="cart-item-name"><h2>{row.saved.name}</h2><p>Недоступен</p></div><button className="icon-button remove-button" aria-label={'Удалить '+row.saved.name} onClick={()=>shop.remove(row.saved.id)}><Icon name="trash"/></button></article>)}
      <div className="delivery-note"><Icon name="link"/><div><h3>Получение через Steam</h3><p>{shop.tradeConfigured?'Trade-URL сохранён. Его можно изменить в кабинете.':'Для получения предметов требуется ссылка на обмен Steam.'}</p><Link href="/account?trade=1&returnTo=cart" className="text-link">{shop.tradeConfigured?'Изменить trade-URL':'Добавить trade-URL'} <Icon name="diagonal" size={16}/></Link></div></div></div>
      <aside className="order-summary"><h2>Сумма заказа<span>↗</span></h2><div className="summary-line"><span>Предметы</span><span>{shop.cart.length} шт.</span></div>
      <div className="checkout-method"><p>Оплата с баланса Chips</p>{shop.user?.steam.connected&&<p className="fine-print">{shop.wallet?'Ваш баланс: '+formatMinor(shop.wallet.availableCoinMinor)+' Chips':shop.walletError?'Не удалось загрузить баланс.':'Загружаем баланс…'}{shop.walletError&&<button className="text-link" onClick={shop.refreshWallet}>Повторить</button>}</p>}</div>
      <div className="receipt-tear" aria-hidden="true"/><div className="order-total"><span>Итого</span><strong>{complete?formatMinor(total):'—'} <small>Chips</small></strong><span>≈ {complete?formatMinor(chipsToRub(total)):'—'} ₽</span>
      {missing>0?<small className="total-rounding">Не хватает {formatMinor(missing)} Chips (≈ {formatMinor(chipsToRub(missing))} ₽)</small>:<small className="total-rounding">Рублёвый итог рассчитан по общей сумме Chips.</small>}</div>
      {missing>0&&!pending?<Link className="button primary full" href={topup}>Пополнить баланс <Icon name="arrow"/></Link>:
      <button className="button primary full" disabled={busy||shop.cartLoading||(!pending&&!complete)||!!shop.user?.steam.connected&&!pending&&!shop.wallet} onClick={()=>void checkout()}>{busy?'Проверяем покупку…':pending?'Проверить результат покупки':shop.user?.steam.connected?'Купить предметы':'Войти через Steam'}<Icon name="arrow"/></button>}
      {message&&<p className="form-message" role="status">{message}</p>}</aside>
    </div>}
  </div>;
}
