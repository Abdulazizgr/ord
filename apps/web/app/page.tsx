'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAppStore } from '@/lib/store';
import { getDefaultRouteForRole } from '@/lib/route-guard';
import { AppShellSkeleton } from '@/components/ui/skeleton';

export default function RootPage() {
  const router = useRouter();
  const { currentUser, login } = useAppStore();

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const storedToken = localStorage.getItem('cafe_token');
      const storedUser = localStorage.getItem('cafe_user');

      if (storedToken && storedUser) {
        try {
          const user = JSON.parse(storedUser);
          if (!currentUser) {
            login(storedToken, user);
          }
          const target = getDefaultRouteForRole(user.role);
          router.replace(target);
          return;
        } catch (e) {
          localStorage.removeItem('cafe_token');
          localStorage.removeItem('cafe_user');
        }
      }

      if (currentUser) {
        router.replace(getDefaultRouteForRole(currentUser.role));
      } else {
        router.replace('/login');
      }
    }
  }, [currentUser, login, router]);

  return <AppShellSkeleton />;
}
