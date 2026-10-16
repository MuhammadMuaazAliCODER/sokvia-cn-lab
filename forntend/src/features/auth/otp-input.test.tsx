import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { OtpInput } from './otp-input';

describe('OtpInput',()=>{
  it('accepts a complete pasted code',async()=>{const onChange=vi.fn();render(<OtpInput value="" onChange={onChange}/>);await userEvent.click(screen.getByLabelText('Digit 1'));await userEvent.paste('123456');expect(onChange).toHaveBeenCalledWith('123456')});
});
