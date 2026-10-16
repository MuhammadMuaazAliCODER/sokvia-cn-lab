import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router-dom';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { authService } from '../../services/endpoints';
import { toApiProblem } from '../../services/api';
import { registerSchema, type RegisterForm } from './schemas';

export function RegisterPage() {
  const [serverError,setServerError]=useState(''); const navigate=useNavigate();
  const {register,handleSubmit,formState:{errors,isSubmitting}}=useForm<RegisterForm>({resolver:zodResolver(registerSchema),defaultValues:{displayName:'',username:'',email:'',password:'',confirmPassword:''}});
  const submit=handleSubmit(async ({confirmPassword:_,...values})=>{setServerError('');try{const pending=await authService.register(values);sessionStorage.setItem('sokvia-verification',JSON.stringify(pending));navigate('/verify-email',{replace:true,state:pending});}catch(error){setServerError(toApiProblem(error).message);}});
  return <div className="w-full"><p className="text-sm font-semibold text-[var(--brand)]">Start connecting</p><h1 className="mt-2 text-3xl font-bold tracking-[-.035em]">Create your account</h1><p className="mt-2 text-sm muted">A few details, then you’re ready to talk.</p><form className="mt-7 grid gap-4" onSubmit={submit} noValidate>{serverError&&<div role="alert" className="rounded-xl bg-[color-mix(in_srgb,var(--danger)_8%,transparent)] p-3 text-sm text-[var(--danger)]">{serverError}</div>}<Input label="Display name" autoComplete="name" error={errors.displayName?.message} {...register('displayName')}/><div className="grid gap-4 sm:grid-cols-2"><Input label="Username" autoComplete="username" error={errors.username?.message} {...register('username')}/><Input label="Email" type="email" autoComplete="email" error={errors.email?.message} {...register('email')}/></div><Input label="Password" type="password" autoComplete="new-password" hint="8+ characters, uppercase letter, and number" error={errors.password?.message} {...register('password')}/><Input label="Confirm password" type="password" autoComplete="new-password" error={errors.confirmPassword?.message} {...register('confirmPassword')}/><Button type="submit" className="mt-2" loading={isSubmitting}>Create account</Button></form><p className="mt-6 text-center text-sm muted">Already have an account? <Link to="/login" className="font-semibold text-[var(--brand)] hover:underline">Sign in</Link></p></div>;
}
