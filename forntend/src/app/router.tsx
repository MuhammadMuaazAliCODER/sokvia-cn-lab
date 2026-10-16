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
const AdminLayout=lazy(()=>import('../features/admin/admin-layout').then(m=>({default:m.AdminLayout})));
const AdminDashboard=lazy(()=>import('../features/admin/dashboard/admin-dashboard').then(m=>({default:m.AdminDashboard})));
const AdminResourcePage=lazy(()=>import('../features/admin/admin-resource-page').then(m=>({default:m.AdminResourcePage})));
const pending=<main className="grid min-h-screen place-items-center"><div className="w-80"><LoadingBlock/></div></main>;
const deferred=(node:ReactNode)=><Suspense fallback={pending}>{node}</Suspense>;

const router=createBrowserRouter([
  {path:'/',element:deferred(<LandingPage/>)},
  {element:deferred(<AuthLayout/>),children:[{path:'/login',element:deferred(<LoginPage/>)},{path:'/register',element:deferred(<RegisterPage/>)},{path:'/verify-email',element:deferred(<VerifyEmailPage/>)},{path:'/forgot-password',element:deferred(<ForgotPasswordPage/>)},{path:'/reset-password',element:deferred(<ResetPasswordPage/>)}]},
  {element:<ProtectedRoute/>,children:[{path:'/app',element:deferred(<ChatLayout/>),children:[{index:true,element:deferred(<ChatPage/>)},{path:'groups',element:deferred(<GroupsPage/>)},{path:'calls',element:deferred(<CallsPage/>)},{path:'contacts',element:deferred(<ContactsPage/>)},{path:'settings',element:deferred(<SettingsPage/>)},{path:'profile',element:deferred(<ProfilePage/>)}]}]},
  {element:<ProtectedRoute roles={['admin','moderator']}/>,children:[{path:'/admin',element:deferred(<AdminLayout/>),children:[{index:true,element:deferred(<AdminDashboard/>)},{path:'members',element:deferred(<AdminResourcePage title="Member management" description="Accounts, roles, access, and active sessions." endpoint="users"/>)},{path:'groups',element:deferred(<AdminResourcePage title="Group management" description="Ownership, membership, and authorized moderation." endpoint="groups"/>)},{path:'monitoring',element:deferred(<AdminResourcePage title="Network monitoring" description="Live TCP bridge health, throughput, latency, and connected clients." endpoint="monitoring"/>)},{path:'reports',element:deferred(<AdminResourcePage title="Reports" description="Review and resolve community reports without exposing private conversations." endpoint="reports"/>)},{path:'audit-logs',element:deferred(<AdminResourcePage title="Audit logs" description="Searchable, non-sensitive records of administrator actions." endpoint="audit-logs"/>)},{path:'settings',element:deferred(<AdminResourcePage title="Operational settings" description="Server-supported registration, upload, file, and group policies." endpoint="settings"/>)}]}]},
  {path:'/unauthorized',element:<ErrorPage type="unauthorized"/>},{path:'/forbidden',element:<ErrorPage type="forbidden"/>},{path:'/unavailable',element:<ErrorPage type="unavailable"/>},{path:'/suspended',element:<ErrorPage type="suspended"/>},{path:'*',element:<ErrorPage type="404"/>},
]);
export function AppRouter(){return <RouterProvider router={router}/>}
