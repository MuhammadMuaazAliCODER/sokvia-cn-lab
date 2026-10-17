import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppNotification } from '../../types/contracts';
import { NotificationCenter } from './notification-center';

const notification:AppNotification={id:'notice-1',notificationType:'private_message',actorId:'user-2',actorName:'Muaaz',referenceType:'conversation',referenceId:'conversation-1',title:'Muaaz',preview:'Hello',createdAt:new Date().toISOString()};
const {markRead}=vi.hoisted(()=>({markRead:vi.fn()}));

vi.mock('../../services/endpoints',()=>({notificationService:{
  list:vi.fn(async()=>({items:[{id:'notice-1',notificationType:'private_message',actorId:'user-2',actorName:'Muaaz',referenceType:'conversation',referenceId:'conversation-1',title:'Muaaz',preview:'Hello',createdAt:new Date().toISOString()}]})),unreadCount:vi.fn(async()=>({count:1})),
  markRead,markAllRead:vi.fn(async()=>({updated:1})),dismiss:vi.fn(async()=>undefined),
  clearRead:vi.fn(async()=>({dismissed:1})),preferences:vi.fn(async()=>({inAppToasts:true,privateMessages:true,groupMessages:true,callAlerts:true,groupActivity:true,sounds:false,showPreviews:true,quietHoursEnabled:false,quietHoursStart:'22:00',quietHoursEnd:'07:00'})),
}}));

describe('NotificationCenter',()=>{
  beforeEach(()=>{markRead.mockReset();markRead.mockResolvedValue({...notification,readAt:new Date().toISOString()});});
  it('shows the unread badge and opens a persisted notification',async()=>{
    const client=new QueryClient({defaultOptions:{queries:{retry:false},mutations:{retry:false}}});
    render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/app']}><NotificationCenter/></MemoryRouter></QueryClientProvider>);
    const bell=await screen.findByRole('button',{name:'Notifications (1 unread)'},{timeout:10_000});
    fireEvent.click(bell);
    expect(await screen.findByText('Hello')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button',{name:'Open notification: Muaaz'}));
    await waitFor(()=>expect(markRead.mock.calls[0]?.[0]).toBe('notice-1'));
  },15_000);
});
