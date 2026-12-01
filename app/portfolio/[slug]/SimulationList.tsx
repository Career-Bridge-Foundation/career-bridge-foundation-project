import type { SimulationOnPortfolio } from '@/lib/portfolio/getPortfolioBySlug';
import type { PortfolioLayout } from '@/lib/portfolio/displaySettings';
import { SimulationCard } from './SimulationCard';

/**
 * Renders the portfolio's simulations in the candidate's chosen layout
 * (portfolio_profiles.display_settings.layout). Shared by every template, so
 * the template controls the page style and this controls the arrangement.
 *
 *   list    — full-width cards, one per row (the original layout)
 *   grid    — two-column cards on wider screens
 *   compact — one slim row per simulation, no expandable details
 */
export function SimulationList({
  simulations,
  layout,
  baseDelay,
}: {
  simulations: SimulationOnPortfolio[];
  layout: PortfolioLayout;
  baseDelay: number;
}) {
  const containerClass =
    layout === 'grid'
      ? 'grid grid-cols-1 md:grid-cols-2 items-start'
      : 'flex flex-col';
  const gap = layout === 'compact' ? '6px' : '10px';

  return (
    <div className={containerClass} style={{ gap }}>
      {simulations.map((sim, i) => (
        <SimulationCard
          key={sim.simulationSlug}
          sim={sim}
          compact={layout === 'compact'}
          animationDelay={baseDelay + i * (layout === 'compact' ? 0.05 : 0.1)}
        />
      ))}
    </div>
  );
}
