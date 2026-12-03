"use client";
import {useState} from 'react';
import Link from 'next/link';
import {validTradeUrl} from '@/lib/validation';
import {formatMinor,parseAmount} from '@/lib/money';
import {paymentLabel} from '@/lib/checkout-payment';
import {useResource} from '@/lib/use-resource';
import {useShop} from './shop-provider';
import {Icon} from './icon';
import {Price} from './price';
import {BalanceForm} from './topups';
import {RevealText} from './motion';

type Order={id:string;createdAt:string;status:string;totalCoinMinor:number;lines:{id:string;title:string;fulfillmentStage:string}[]};
type Transaction={id:string;createdAt:string;reason:string;direction:string;amountCoinMinor:number};
type PaymentRow={id:string;createdAt:string;amountMinor:number;kind:string;status:string;fulfillmentStatus:string|null;failureReason:string|null};
const stages:Record<string,string>={held:'В обработке',fulfilled:'Доставлен',failed:'Не выполнен',partially_fulfilled:'Доставлен частично',manual_review:'На проверке',pending:'Ожидает отправки',trade_offer_sent:'Обмен отправлен',trade_protection:'Под защитой обмена',delivered:'Доставлен',needs_review:'На проверке'};
const tabs=[['overview','Обзор','user','ОБЗОР'],['orders','Мои покупки','cart','ПОКУПКИ'],['transactions','История операций','clock','ОПЕРАЦИИ'],['balance','Пополнить баланс','wallet','ПОПОЛНЕНИЕ']];

function TradeForm({returnToCart}:{returnToCart:boolean}){
  const shop=useShop(),[url,setUrl]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  async function submit(){
    if(!validTradeUrl(url.trim())){setError('Нужна ссылка Steam с параметрами partner и token.');return;}
    setBusy(true);setError('');
    try{await shop.saveTradeUrl(url.trim());setUrl('');}
    catch{setError('Не удалось сохранить ссылку. Проверьте, что она принадлежит вашему аккаунту Steam.');}
    finally{setBusy(false);}
  }
  return <form className="trade-form" onSubmit={e=>{e.preventDefault();void submit();}}>
    <label className="field-label" htmlFor="trade-url">Ссылка на обмен Steam</label><div className="trade-input-row"><input className="text-input" id="trade-url" type="url" maxLength={250} placeholder="https://steamcommunity.com/tradeoffer/new/?partner=…" value={url} aria-invalid={!!error} onChange={e=>{setUrl(e.target.value);setError('');}} required/><button className="button primary" disabled={busy} type="submit">Сохранить <Icon name="check" size={18}/></button></div>
    <a className="text-link" href="https://steamcommunity.com/my/tradeoffers/privacy" target="_blank" rel="noreferrer">Где найти trade-URL <Icon name="diagonal" size={15}/></a>
    {error?<p className="form-message" role="alert">{error}</p>:shop.tradeConfigured&&<p className="form-message success" role="status">Trade-URL сохранён. {returnToCart&&<Link href="/cart" className="text-link">Продолжить покупку</Link>}</p>}
  </form>;
}
function EmptyHistory({text}:{text:string}){return <div className="history-empty"><Icon name="clock"/><p>{text}</p></div>;}
function Retry({reload}:{reload:()=>void}){return <p className="form-message" role="alert">Не удалось загрузить данные. <button className="text-link" onClick={reload}>Повторить</button></p>;}
function Orders({owner,recent=false}:{owner:string;recent?:boolean}){
  const result=useResource<{orders:Order[]}>('/orders/me',owner);
  if(result.failed)return <Retry reload={result.reload}/>;
  if(!result.data)return <p role="status">Загружаем покупки…</p>;
  if(!result.data.orders.length)return <EmptyHistory text={recent?"Покупок пока нет.":"Покупок пока нет. Здесь появятся состав и статус заказов."}/>;
  return (recent?result.data.orders.slice(0,3):result.data.orders).map(order=><article className="account-panel" key={order.id}>
    <h3>Заказ {order.id}</h3><p>{new Date(order.createdAt).toLocaleString('ru-RU')} · {stages[order.status]??'В обработке'}</p>
    <Price minor={order.totalCoinMinor}/><ul>{order.lines.map(item=><li key={item.id}>{item.title} · {stages[item.fulfillmentStage]??'В обработке'}</li>)}</ul>
  </article>);
}
function Transactions({owner,steam}:{owner:string;steam:boolean}){
  const ledger=useResource<{transactions:Transaction[]}>(steam?'/wallet/me/transactions':null,owner);
  const history=useResource<{payments:PaymentRow[]}>('/payments/me/history',owner);
  if(ledger.failed||history.failed)return <Retry reload={()=>{ledger.reload();history.reload();}}/>;
  if(ledger.loading||history.loading)return <p role="status">Загружаем операции…</p>;
  const rows=[
    ...(ledger.data?.transactions??[]).map(row=>({key:'ledger-'+row.id,date:row.createdAt,title:row.reason==='top_up'?'Зачисление на баланс Chips':'Покупка предметов',description:(row.direction==='credit'?'+':'−')+formatMinor(row.amountCoinMinor)+' Chips',href:''})),
    ...(history.data?.payments??[]).map(row=>({key:'payment-'+row.id,date:row.createdAt,title:row.kind==='coins_top_up'?'Пополнение Chips':'Пополнение Steam',description:formatMinor(row.amountMinor)+' ₽ · '+paymentLabel(row.status,row.kind==='coins_top_up'?'wallet_topup':'steam_refill',row.fulfillmentStatus,row.failureReason),href:'/payments/return?session='+encodeURIComponent(row.id)})),
  ].sort((a,b)=>b.date.localeCompare(a.date));
  return rows.length?rows.map(row=><article className="account-panel" key={row.key}><h3>{row.title}</h3><p>{new Date(row.date).toLocaleString('ru-RU')}</p><p>{row.description}</p>{row.href&&<Link href={row.href} className="text-link">Статус платежа <Icon name="arrow"/></Link>}</article>):<EmptyHistory text="Операций пока нет."/>;
}

type Props={initialTab?:string;amount?:string;returnToCart:boolean};
export function AccountView(props:Props){
  const shop=useShop();
  if(shop.sessionLoading)return <div className="page-container"><p role="status">Загружаем кабинет…</p></div>;
  if(shop.sessionError)return <div className="page-container"><Retry reload={shop.refreshSession}/></div>;
  if(!shop.user)return <div className="page-container account-guest"><span className="account-guest-art" aria-hidden="true">C</span><div className="dialog-symbol"><Icon name="steam" size={40}/></div><h1><span className="title-mask"><span>Личный</span></span><span className="title-mask"><span className="pink">кабинет</span></span></h1><p className="muted">Баланс, покупки и настройки получения скинов.<br/>Откройте кабинет для просмотра настроек.</p><button className="button primary" onClick={()=>shop.login()}>Войти через Steam <Icon name="arrow"/></button></div>;
  return <Dashboard key={JSON.stringify([shop.user.id,props])} {...props}/>;
}
function Dashboard({initialTab,amount,returnToCart}:Props){
  const shop=useShop(),user=shop.user!;
  const [tab,setTab]=useState(tabs.find(t=>t[0]===initialTab)?.[0]??'overview');
  const initialAmount=typeof amount==='string'&&parseAmount(amount,10)!==null?amount:'1 000';
  return <div className="page-container account-page ym-hide-content"><div className="page-heading"><div><h1>Личный <span className="pink">кабинет</span></h1></div></div>
    <div className="account-layout"><aside className="account-sidebar"><div className="profile-avatar">C<span>↗</span></div><h2>Профиль Steam</h2><p className="fine-print">Steam ID<br/><span className="steam-id">{user.steam.steamId64??'Не подключён'}</span></p><p className="account-connection-note">Ссылка на обмен и настройки получения предметов.</p>
    <nav aria-label="Разделы кабинета">{tabs.map(([id,name,icon])=><button key={id} aria-current={tab===id?'page':undefined} className={tab===id?'active':''} onClick={()=>setTab(id)}><Icon name={icon} size={18}/>{name}<Icon name="arrow" size={16}/></button>)}<Link href="/cart"><Icon name="cart" size={18}/>Корзина<span>{shop.cart.length}</span></Link><button onClick={shop.logout}><Icon name="logout" size={18}/>Выйти</button></nav></aside>
    <div className="account-main"><div className="account-section-label"><span><RevealText text={tabs.find(t=>t[0]===tab)![3]}/></span><span>НАСТРОЙКИ АККАУНТА</span></div><div className={'account-tab-content account-tab-'+tab} key={tab}>
    {tab==='overview'&&<><section className="account-balance"><span className="balance-watermark" aria-hidden="true">C</span><div>{shop.wallet?<Price minor={shop.wallet.availableCoinMinor} large/>:shop.walletError?<Retry reload={shop.refreshWallet}/>:<p role="status">{user.steam.connected?'Загружаем баланс…':'Подключите аккаунт Steam'}</p>}<p>1 ₽ = 1,7 Chips</p></div><button className="button primary" onClick={()=>setTab('balance')}>Пополнить <Icon name="plus"/></button></section>
    <section className="account-panel trade-panel"><div className="panel-heading"><h2>Ссылка для получения предметов</h2><Icon name="link"/></div><p className="muted">Сохраните trade-URL аккаунта, на который нужно отправлять предметы.</p>{user.steam.connected?<TradeForm returnToCart={returnToCart}/>:<button className="button primary" onClick={()=>shop.login()}>Подключить Steam</button>}</section>
    <section className="account-panel"><div className="panel-heading"><h2>Электронная почта</h2></div>{user.email?.verified?<p>{user.email.address}</p>:<button className="text-link" onClick={()=>shop.login('email')}>Подтвердить почту <Icon name="arrow" size={18}/></button>}</section>
    <section className="account-panel recent-panel"><div className="panel-heading"><h2>Последние покупки</h2><button className="text-link" onClick={()=>setTab('orders')}>Все покупки <Icon name="arrow" size={18}/></button></div><Orders owner={user.id} recent/></section></>}
    {tab==='balance'&&<section className="account-panel account-topup"><h2>Пополнение баланса<br/><span className="pink">Расчёт в Chips</span></h2><p className="muted">1 ₽ = 1,7 Chips. Минимальное пополнение — 17 Chips (10 ₽).</p><BalanceForm initialAmount={initialAmount} returnToCart={returnToCart}/>{returnToCart&&<Link href="/cart" className="text-link">Вернуться в корзину</Link>}</section>}
    {tab==='orders'&&<section className="account-panel"><div className="panel-heading"><h2>Мои покупки</h2></div><Orders owner={user.id}/></section>}
    {tab==='transactions'&&<section className="account-panel"><div className="panel-heading"><h2>История операций</h2></div><Transactions owner={user.id} steam={user.steam.connected}/></section>}
    </div></div></div></div>;
}
