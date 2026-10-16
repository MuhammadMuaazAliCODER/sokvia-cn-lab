import { zodResolver } from '@hookform/resolvers/zod';
import { Eye, EyeOff } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { authService } from '../../services/endpoints';
import { toApiProblem } from '../../services/api';
import { useAuthStore } from '../../stores/auth-store';
import { loginSchema, type LoginForm } from './schemas';

export function LoginPage() {
  const [showPassword, setShowPassword] = useState(false); const [serverError, setServerError] = useState('');
  const setSession = useAuthStore((s) => s.setSession); const navigate = useNavigate(); const location = useLocation();
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<LoginForm>({ resolver: zodResolver(loginSchema), defaultValues: { identifier: '', password: '' } });
  const submit = handleSubmit(async (values) => { setServerError(''); try { const session = await authService.login(values); setSession(session.user, session.accessToken); const target = (location.state as { from?: string } | null)?.from || '/app'; navigate(target, { replace: true }); } catch (error) { setServerError(toApiProblem(error).message); } });
  return <div className="w-full"><p className="text-sm font-semibold text-[var(--brand)]">Welcome back</p><h1 className="mt-2 text-3xl font-bold tracking-[-.035em]">Sign in to Sokvia</h1><p className="mt-2 text-sm muted">Continue where your conversations left off.</p>
    <form className="mt-8 grid gap-5" onSubmit={submit} noValidate>{serverError && <div className="rounded-xl border border-[color-mix(in_srgb,var(--danger)_28%,transparent)] bg-[color-mix(in_srgb,var(--danger)_8%,transparent)] p-3 text-sm text-[var(--danger)]" role="alert">{serverError}</div>}<Input label="Username or email" autoComplete="username" error={errors.identifier?.message} {...register('identifier')}/><div className="relative"><Input label="Password" type={showPassword?'text':'password'} autoComplete="current-password" error={errors.password?.message} {...register('password')}/><button type="button" className="absolute right-3 top-9 muted" onClick={()=>setShowPassword(!showPassword)} aria-label={showPassword?'Hide password':'Show password'}>{showPassword?<EyeOff className="size-4"/>:<Eye className="size-4"/>}</button></div><div className="-mt-2 text-right"><Link to="/forgot-password" className="text-xs font-semibold text-[var(--brand)] hover:underline">Forgot password?</Link></div><Button type="submit" className="mt-1 h-11" loading={isSubmitting}>Sign in</Button></form>
    <p className="mt-7 text-center text-sm muted">New to Sokvia? <Link to="/register" className="font-semibold text-[var(--brand)] hover:underline">Create an account</Link></p></div>;
}
