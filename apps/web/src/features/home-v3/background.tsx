import s from './home-v3.module.css';

/** Decorative handoff layers: no data, focus targets, layout space or event handlers. */
export function PageBackground() {
  return (
    <div className={s.pageBackground} aria-hidden="true">
      <div className={s.edgeGrid} />
      <div className={s.atmosphere}>
        <i className={s.atmosphereLime} />
        <i className={s.atmosphereTeal} />
        <i className={s.atmosphereOlive} />
        <div className={s.floorGrid} />
        <div className={s.atmosphereGrid} />
        <div className={s.lightLineLeft} />
        <div className={s.lightLineRight} />
        <div className={s.vignette} />
      </div>
      <div className={s.backgroundGrain} />
    </div>
  );
}

export function HeroBackground() {
  return (
    <div className={s.heroBackground} aria-hidden="true">
      <div className={s.heroAurora} />
      <div className={s.heroRiskGlow} />
      <div className={s.heroGrid} />
      <div className={s.heroDots} />
      <div className={s.heroBeam} />
      <div className={s.heroScrim} />
    </div>
  );
}
