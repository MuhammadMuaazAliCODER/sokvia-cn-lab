import { z } from 'zod';

export const loginSchema = z.object({ identifier: z.string().min(3, 'Enter your username or email.'), password: z.string().min(8, 'Password must be at least 8 characters.') });
export const registerSchema = z.object({
  displayName: z.string().min(2, 'Display name must be at least 2 characters.').max(60),
  username: z.string().min(3).max(30).regex(/^[a-zA-Z0-9_]+$/, 'Use only letters, numbers, and underscores.'),
  email: z.email('Enter a valid email address.'),
  password: z.string().min(8, 'Use at least 8 characters.').regex(/[A-Z]/, 'Add an uppercase letter.').regex(/[0-9]/, 'Add a number.'),
  confirmPassword: z.string(),
}).refine((data) => data.password === data.confirmPassword, { path: ['confirmPassword'], message: 'Passwords do not match.' });

export type LoginForm = z.infer<typeof loginSchema>;
export type RegisterForm = z.infer<typeof registerSchema>;
