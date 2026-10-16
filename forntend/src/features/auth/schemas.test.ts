import { describe, expect, it } from 'vitest';
import { loginSchema, registerSchema } from './schemas';

describe('authentication schemas', () => {
  it('rejects an invalid login', () => expect(loginSchema.safeParse({ identifier: 'a', password: 'short' }).success).toBe(false));
  it('requires matching strong passwords', () => expect(registerSchema.safeParse({ displayName: 'Maya Chen', username: 'maya', email: 'maya@example.com', password: 'Strongpass1', confirmPassword: 'different' }).success).toBe(false));
  it('accepts a valid registration', () => expect(registerSchema.safeParse({ displayName: 'Maya Chen', username: 'maya', email: 'maya@example.com', password: 'Strongpass1', confirmPassword: 'Strongpass1' }).success).toBe(true));
});
