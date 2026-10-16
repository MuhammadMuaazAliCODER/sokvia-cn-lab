import { useRef } from 'react';

export function OtpInput({value,onChange,disabled}:{value:string;onChange:(value:string)=>void;disabled?:boolean}) {
  const refs=useRef<Array<HTMLInputElement|null>>([]); const digits=Array.from({length:6},(_,i)=>value[i]||'');
  const update=(index:number,next:string)=>{const digit=next.replace(/\D/g,'').slice(-1);const values=[...digits];values[index]=digit;onChange(values.join(''));if(digit&&index<5)refs.current[index+1]?.focus();};
  return <fieldset disabled={disabled} className="grid grid-cols-6 gap-2" aria-label="Six-digit verification code">
    {digits.map((digit,index)=><input key={index} ref={node=>{refs.current[index]=node}} value={digit} inputMode="numeric" autoComplete={index===0?'one-time-code':'off'} maxLength={1} aria-label={`Digit ${index+1}`} className="h-13 min-w-0 rounded-xl border border-[var(--border)] bg-[var(--panel-2)] text-center text-xl font-bold outline-none focus:border-[var(--brand)] focus:ring-2 focus:ring-[color-mix(in_srgb,var(--brand)_18%,transparent)]" onChange={e=>update(index,e.target.value)} onKeyDown={e=>{if(e.key==='Backspace'&&!digit&&index>0)refs.current[index-1]?.focus();}} onPaste={e=>{const pasted=e.clipboardData.getData('text').replace(/\D/g,'').slice(0,6);if(pasted){e.preventDefault();onChange(pasted);refs.current[Math.min(5,pasted.length-1)]?.focus();}}}/>) }
  </fieldset>;
}
