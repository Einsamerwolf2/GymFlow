'use client';

import * as React from 'react';

import useUser from '@/features/auth/useUser';
import { canAccessPage } from '@/features/auth/page-access';
import { NavMain } from '@/components/nav-main';
import { NavUser } from '@/components/nav-user';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from '@/components/ui/sidebar';
import {
  CreditCard,
  Dumbbell,
  Building2,
  Gem,
  LayoutDashboard,
  LifeBuoy,
  Settings,
  ShoppingCart,
  UserCheck,
  Users,
} from 'lucide-react';
import { NavLink } from 'react-router-dom';

const data = {
  user: {
    name: 'shadcn',
    email: 'm@example.com',
    avatar: '/avatars/shadcn.jpg',
  },
  navMain: [
    {
      title: 'Dashboard',
      url: '/dashboard',
      page: 'dashboard' as const,
      icon: LayoutDashboard,
    },
    {
      title: 'Members',
      url: '/members',
      page: 'members' as const,
      icon: Users,
    },
    {
      title: 'Check-In',
      url: '/check-in',
      page: 'check-in' as const,
      icon: UserCheck,
    },
    {
      title: 'Payments',
      url: '/payments',
      page: 'payments' as const,
      icon: CreditCard,
    },
    {
      title: 'Products',
      url: '/products',
      page: 'products' as const,
      icon: ShoppingCart,
    },
    {
      title: 'Promo',
      url: '/promo',
      page: 'promo' as const,
      icon: Gem,
    },
    {
      title: 'Settings',
      url: '/settings',
      page: 'settings' as const,
      icon: Settings,
    },
    {
      title: 'Ginásios e contas',
      url: '/management',
      page: 'management' as const,
      icon: Building2,
    },
  ],
};

export function AppSidebar({ ...props }: React.ComponentProps<typeof Sidebar>) {
  const currentUser = useUser();
  const user = currentUser ?? { name: 'Guest', email: 'guest@example.com' };
  const navItems = data.navMain
    .filter((item) => currentUser && canAccessPage(currentUser.role, item.page))
    .map((item) => ({
      title: item.title,
      url: item.url,
      icon: item.icon,
    }));
  return (
    <Sidebar collapsible="offcanvas" {...props}>
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              size="lg"
              className="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground"
            >
              <div className=" flex aspect-square size-8 items-center justify-center rounded-lg">
                <Dumbbell className="!size-8" />
              </div>
              <div className="grid flex-1 text-left text-sm leading-tight">
                <span className="truncate font-bold">GymFlow</span>
                <span className="truncate text-xs">Gym Management</span>
              </div>
              <NavLink to="/dashboard" />
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <NavMain items={navItems} />
      </SidebarContent>
      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton asChild>
              <NavLink to="/help">
                <LifeBuoy />
                <span>Ajuda e sugestões</span>
              </NavLink>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
        <NavUser user={{ ...user, avatar: '/avatars/shadcn.jpg' }} />
      </SidebarFooter>
    </Sidebar>
  );
}
