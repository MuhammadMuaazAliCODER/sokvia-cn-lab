import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useNavigate } from 'react-router-dom';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { toApiProblem } from '../../services/api';
import { authService } from '../../services/endpoints';

export function ForgotPasswordPage(){const navigate=useNavigate();const[error,setError]=useState('');const{register,handleSubmit,formState:{errors,isSubmitting}}=useForm<{email:string}>();const submit=handleSubmit(async({email})=>{setError('');try{const pending=await authService.forgotPassword(email);sessionStorage.setItem('sokvia-password-reset',JSON.stringify(pending));navigate('/reset-password',{state:pending})}catch(e){setError(toApiProblem(e).message)}});return <div className="w-full"><p className="text-sm font-semibold text-[var(--brand)]">Account recovery</p><h1 className="mt-2 text-3xl font-bold">Forgot your password?</h1><p className="mt-2 text-sm muted">Enter your email. If an eligible account exists, we’ll send a six-digit reset code.</p><form className="mt-8 grid gap-5" onSubmit={submit}>{error&&<p role="alert" className="text-sm text-[var(--danger)]">{error}</p>}<Input label="Email" type="email" error={errors.email?.message} {...register('email',{required:'Enter your email address.'})}/><Button loading={isSubmitting}>Continue</Button></form></div>}
