// A bust/portrait may frame out the lower body. Full views must clear all edges.
export function checkFraming({ width, height, visiblePixels, margins }, view) {
  const minMargin = Math.max(2, Math.ceil(Math.min(width, height) * .006));
  const requiredEdges = ['top', 'left', 'right'];
  if (view === 'full') requiredEdges.push('bottom');
  const croppedEdges = requiredEdges.filter(edge => margins[edge] < minMargin);
  const substantial = visiblePixels >= width * height * .025;
  return { passed: substantial && croppedEdges.length === 0, minMargin, requiredEdges, croppedEdges, substantial };
}
