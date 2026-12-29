import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { EmptyPortfolio } from './_portfolio-shell';

export default async function PortfolioLandingPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  // On a partner subdomain the talent stays on their own portfolio page
  // (the editor, which also handles "no portfolio yet"). The public
  // /portfolio/[slug] page is always forced onto the main app host by
  // middleware, so redirecting there would take them off the subdomain.
  if (user && (await headers()).get('x-partner-id')) {
    redirect('/portfolio/edit');
  }

  if (user) {
    const { data: profile } = await supabase
      .from('portfolio_profiles')
      .select('slug')
      .eq('user_id', user.id)
      .eq('is_public', true)
      .maybeSingle();

    if (profile?.slug) {
      redirect(`/portfolio/${profile.slug}`);
    }
  }

  return <EmptyPortfolio />;
}
