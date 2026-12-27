import './astralink-loader.css';

const animation = import.meta.env.BASE_URL + 'assets/identity/astralink-signin-logo.html?loop=1';

/** Every waiting state uses the exact same sign-in artwork and timeline. */
function LogoAnimation() {
  return <iframe className="astralink-loader__animation" src={animation} title="Astralink" aria-hidden="true" tabIndex={-1} />;
}

/** Small actions retain their existing accessible action name. */
export function AstralinkBusyIcon() {
  return <span className="astralink-busy-icon" aria-hidden="true"><LogoAnimation /></span>;
}

/** No visible status copy, no artificial wait. Screen readers retain the label. */
export function AstralinkLoader({ label = 'Loading…', variant = 'compact' }: {
  label?: string;
  variant?: 'full' | 'compact';
}) {
  return (
    <div className={'astralink-loader astralink-loader--' + variant} role="status" aria-label={label} aria-live="polite">
      <div className="astralink-loader__media"><LogoAnimation /></div>
    </div>
  );
}
