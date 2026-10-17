import { lazy, Suspense, type ReactNode } from 'react';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import { LoadingBlock } from '../components/common/feedback';
import { ErrorPage } from '../features/errors/error-page';
import { ProtectedRoute } from './route-guards';

const LandingPage=lazy(()=>import('../features/landing/landing-page').then(m=>({default:m.LandingPage})));
const AuthLayout=lazy(()=>import('../features/auth/auth-layout').then(m=>({default:m.AuthLayout})));
const LoginPage=lazy(()=>import('../features/auth/login-page').then(m=>({default:m.LoginPage})));
const RegisterPage=lazy(()=>import('../features/auth/register-page').then(m=>({default:m.RegisterPage})));
const VerifyEmailPage=lazy(()=>import('../features/auth/verify-email-page').then(m=>({default:m.VerifyEmailPage})));
const ForgotPasswordPage=lazy(()=>import('../features/auth/forgot-password-page').then(m=>({default:m.ForgotPasswordPage})));
const ResetPasswordPage=lazy(()=>import('../features/auth/reset-password-page').then(m=>({default:m.ResetPasswordPage})));
const ChatLayout=lazy(()=>import('../features/chat/chat-layout').then(m=>({default:m.ChatLayout})));
const ChatPage=lazy(()=>import('../features/chat/chat-page').then(m=>({default:m.ChatPage})));
const ContactsPage=lazy(()=>import('../features/contacts/contacts-page').then(m=>({default:m.ContactsPage})));
const CallsPage=lazy(()=>import('../features/calls/calls-page').then(m=>({default:m.CallsPage})));
const GroupsPage=lazy(()=>import('../features/groups/groups-page').then(m=>({default:m.GroupsPage})));
const ProfilePage=lazy(()=>import('../features/profile/profile-page').then(m=>({default:m.ProfilePage})));
const SettingsPage=lazy(()=>import('../features/settings/settings-page').then(m=>({default:m.SettingsPage})));
const FeedbackPage=lazy(()=>import('../features/feedback/feedback-page').then(m=>({default:m.FeedbackPage})));
const AdminLayout=lazy(()=>import('../features/admin/admin-layout').then(m=>({default:m.AdminLayout})));
const AdminDashboard=lazy(()=>import('../features/admin/dashboard/admin-dashboard').then(m=>({default:m.AdminDashboard})));
const MembersAdminPage=lazy(()=>import('../features/admin/admin-pages').then(m=>({default:m.MembersAdminPage})));
const GroupsAdminPage=lazy(()=>import('../features/admin/admin-pages').then(m=>({default:m.GroupsAdminPage})));
const MonitoringAdminPage=lazy(()=>import('../features/admin/admin-pages').then(m=>({default:m.MonitoringAdminPage})));
const ReportsAdminPage=lazy(()=>import('../features/admin/admin-pages').then(m=>({default:m.ReportsAdminPage})));
const AuditLogsAdminPage=lazy(()=>import('../features/admin/admin-pages').then(m=>({default:m.AuditLogsAdminPage})));
const AdminSettingsPage=lazy(()=>import('../features/admin/admin-pages').then(m=>({default:m.SettingsAdminPage})));
const FeedbackAdminPage=lazy(()=>import('../features/admin/feedback-admin-page').then(m=>({default:m.FeedbackAdminPage})));
const pending=<main className="grid min-h-screen place-items-center"><div className="w-80"><LoadingBlock/></div></main>;
const deferred=(node:ReactNode)=><Suspense fallback={pending}>{node}</Suspense>;

const router=createBrowserRouter([
  {path:'/',element:deferred(<LandingPage/>)},
  {element:deferred(<AuthLayout/>),children:[{path:'/login',element:deferred(<LoginPage/>)},{path:'/register',element:deferred(<RegisterPage/>)},{path:'/verify-email',element:deferred(<VerifyEmailPage/>)},{path:'/forgot-password',element:deferred(<ForgotPasswordPage/>)},{path:'/reset-password',element:deferred(<ResetPasswordPage/>)}]},
  {element:<ProtectedRoute/>,children:[{path:'/app',element:deferred(<ChatLayout/>),children:[{index:true,element:deferred(<ChatPage/>)},{path:'groups',element:deferred(<GroupsPage/>)},{path:'calls',element:deferred(<CallsPage/>)},{path:'contacts',element:deferred(<ContactsPage/>)},{path:'feedback',element:deferred(<FeedbackPage/>)},{path:'settings',element:deferred(<SettingsPage/>)},{path:'profile',element:deferred(<ProfilePage/>)}]}]},
  {element:<ProtectedRoute roles={['admin','moderator']}/>,children:[{path:'/admin',element:deferred(<AdminLayout/>),children:[{index:true,element:deferred(<AdminDashboard/>)},{path:'members',element:deferred(<MembersAdminPage/>)},{path:'groups',element:deferred(<GroupsAdminPage/>)},{path:'monitoring',element:deferred(<MonitoringAdminPage/>)},{path:'reports',element:deferred(<ReportsAdminPage/>)},{path:'feedback',element:deferred(<FeedbackAdminPage/>)},{path:'audit-logs',element:deferred(<ProtectedRoute roles={['admin']}><AuditLogsAdminPage/></ProtectedRoute>)},{path:'settings',element:deferred(<ProtectedRoute roles={['admin']}><AdminSettingsPage/></ProtectedRoute>)}]}]},
  {path:'/unauthorized',element:<ErrorPage type="unauthorized"/>},{path:'/forbidden',element:<ErrorPage type="forbidden"/>},{path:'/unavailable',element:<ErrorPage type="unavailable"/>},{path:'/suspended',element:<ErrorPage type="suspended"/>},{path:'*',element:<ErrorPage type="404"/>},
]);
export function AppRouter(){return <RouterProvider router={router}/>}
