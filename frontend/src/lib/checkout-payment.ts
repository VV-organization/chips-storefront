import {CommerceError,request,type Payment} from './commerce';

type GuestContext={id:string;csrfToken:string};
export async function paymentContext(customer:{id:string;csrf:string}|null){
  if(customer)return {owner:customer.id,csrf:customer.csrf,prefix:'/payments'};
  const guest=await request<GuestContext>('/payments/guest/context',{});
  return {owner:'guest:'+guest.id,csrf:guest.csrfToken,prefix:'/payments/guest'};
}
export async function readPayment(id:string,check:boolean,csrf:string,signal?:AbortSignal):Promise<Payment>{
  const suffix='/sessions/'+encodeURIComponent(id)+(check?'/check':'');
  if(csrf){
    try{return await request<Payment>('/payments'+suffix,check?{}:undefined,{csrf,signal});}
    catch(error){if(!(error instanceof CommerceError)||![401,403,404].includes(error.status))throw error;}
  }
  let guestCsrf:string|undefined;
  if(check)guestCsrf=(await request<GuestContext>('/payments/guest/context',undefined,{signal})).csrfToken;
  return request<Payment>('/payments/guest/steam-refill'+suffix,check?{}:undefined,{csrf:guestCsrf,signal});
}
export function paymentLabel(status:string,purpose:string,delivery:string|null,failure:string|null=null):string{
  if(status==='paid'){
    if(purpose==='wallet_topup')return 'Баланс Chips пополнен';
    if(delivery==='delivered'||delivery==='fulfilled')return 'Баланс Steam пополнен';
    if(['failed','partial','partially_fulfilled','manual_review'].includes(delivery??''))return 'Оплата получена. Проверяем зачисление на Steam.';
    return 'Оплата получена. Ожидаем зачисления на Steam.';
  }
  if(status==='failed')return failure==='expired'?'Срок оплаты истёк':'Платёж не завершён';
  if(status==='provider_configuration_required')return 'Пополнение временно недоступно';
  if(status==='manual_review')return 'Проверяем результат платежа';
  return 'Ожидаем подтверждения платежа';
}

const returnKey=(id:string)=>'chips:return-cart:'+id;
export function rememberCartReturn(id:string){sessionStorage.setItem(returnKey(id),'1');}
export function consumeCartReturn(id:string){
  if(sessionStorage.getItem(returnKey(id))!=='1')return false;
  sessionStorage.removeItem(returnKey(id));return true;
}
export function openCheckout(id:string,href:string){
  const target=new URL(href);
  if(target.protocol!=='https:'||target.username||target.password)throw new Error('Invalid hosted payment URL');
  const returnUrl=new URL('/payments/return',window.location.origin);
  returnUrl.searchParams.set('session',id);
  const form=document.createElement('form');
  form.method='POST';form.action=target.href;form.hidden=true;
  for(const key of ['successUrl','failUrl']){
    returnUrl.searchParams.set('payment',key==='successUrl'?'success':'failed');
    const field=document.createElement('input');field.type='hidden';field.name=key;field.value=returnUrl.href;form.appendChild(field);
  }
  document.body.appendChild(form);form.submit();
}
