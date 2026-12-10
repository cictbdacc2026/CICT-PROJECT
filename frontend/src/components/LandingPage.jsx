import TempleJourney from './temple3d/TempleJourney'

// The temple site's home page is the 3D walk: the scroll ends at the sheet of
// paper on the study's desk, which is the workspace. The walk's page is part of
// this site's main file, so it is up at once; its 3D scene (three.js and the
// models) loads on its own behind it. Devices that do not get the walk open
// the simple site instead (siteKind.js); if the scene fails here, the walk goes
// on without 3D over its painted sky (TempleJourney's flat form).
export default function LandingPage({ session, onSignedIn }) {
  return <TempleJourney session={session} onSignedIn={onSignedIn} />
}
