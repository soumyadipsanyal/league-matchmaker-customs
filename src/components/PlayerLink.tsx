import type { ReactNode } from 'react';
import { playerHref } from '../lib/routes.ts';

/** A player's name as a link to their page. Pass children to show something other than the name. */
export function PlayerLink({ name, className = '', children }: { name: string; className?: string; children?: ReactNode }) {
  return (
    <a className={`plink${className ? ` ${className}` : ''}`} href={playerHref(name)} title={`${name}'s page`}>
      {children ?? name}
    </a>
  );
}
