// The one switch of Lazurio's layer. Upstream's own suite runs with it off (lazurio/upstream/suite.sh), so it says whether
// upstream's code still works with our seams in it. No setting and no environment variable reaches it: its tests start
// servers with an environment of their own, and a server of ours must never come up without the layer.
export const LAYER = true;
