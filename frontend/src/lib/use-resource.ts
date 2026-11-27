'use client';
import {useCallback,useEffect,useState} from 'react';
import {request} from './commerce';
export function useResource<T>(path:string|null,owner='public') {
  const [revision,setRevision]=useState(0);
  const [response,setResponse]=useState<{key:string;data?:T;failed?:boolean} | null>(null);
  const key=JSON.stringify([path,owner,revision]);
  const reload=useCallback(()=>setRevision(n=>n+1),[]);
  useEffect(()=>{
    if(!path)return;
    const controller=new AbortController();
    request<T>(path,undefined,{signal:controller.signal}).then(data=>{
      if(!controller.signal.aborted)setResponse({key,data});
    }).catch(()=>{if(!controller.signal.aborted)setResponse({key,failed:true});});
    return ()=>controller.abort();
  },[path,key]);
  const current=response?.key===key?response:null;
  return {data:current?.data, failed:!!current?.failed, loading:!!path&&!current,reload};
}
