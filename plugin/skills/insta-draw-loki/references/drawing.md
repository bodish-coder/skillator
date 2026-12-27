# Draw a subject that looks real

Use this when the picture needs a thing (food, a product, a plant) and the user has no
photo. Ask for a photo first: a real one is better than a drawing. Say that the picture is
a drawing, and do not draw a real product so that a buyer can take it for a photo.

A flat shape in two colours looks like clip art. Build the subject in this order:

1. **Light.** Choose one side for the light, and keep it for every part. Fill the body
   with a radial gradient of four stops, with its centre near the light: light, main
   colour, dark, almost black.
2. **Surface.** Put a lit texture on the body with the `lit` filter below. Change
   `baseFrequency` for the grain (small number: large lumps) and `surfaceScale` for the depth.
3. **Second material.** Show the inside, a cut, a label or a leaf in a contrasting colour,
   with its own texture and a rough edge (`feDisplacementMap`).
4. **Depth.** Blur a dark copy under each part that sits on or in another. Put a wide soft
   shadow under the subject, away from the light. Darken the edge that is far from the light.
5. **Small irregular detail.** Crumbs, drops or dust: many, in different sizes, dense near
   the light. Calculate the positions and write them as fixed values.

```html
<svg viewBox="0 0 1000 600" aria-hidden="true"><defs>
  <radialGradient id="body" cx=".36" cy=".18" r=".85">
    <stop offset="0" stop-color="#eeb260"/><stop offset=".34" stop-color="#c9782c"/>
    <stop offset=".68" stop-color="#8a4316"/><stop offset="1" stop-color="#3f1a08"/></radialGradient>
  <filter id="lit" x="0" y="0" width="1" height="1">
    <feTurbulence type="fractalNoise" baseFrequency=".018 .03" numOctaves="5" seed="4" result="n"/>
    <feDiffuseLighting in="n" surfaceScale="9" lighting-color="#fff" result="l">
      <feDistantLight azimuth="235" elevation="58"/></feDiffuseLighting>
    <feComposite in="l" in2="SourceGraphic" operator="in" result="m"/>
    <feBlend in="SourceGraphic" in2="m" mode="multiply"/></filter>
  <filter id="soft" x="-.3" y="-1" width="1.6" height="3"><feGaussianBlur stdDeviation="22"/></filter></defs>
  <ellipse cx="510" cy="520" rx="430" ry="40" opacity=".55" filter="url(#soft)"/>
  <path d="M60 330C60 170 250 80 500 80S940 170 940 330 760 510 500 510 60 480 60 330Z"
    fill="url(#body)" filter="url(#lit)"/>
</svg>
```

## Composition

- Make the subject large: about half of the picture. It can leave the picture at one side.
- Give the most important word or number a second colour, or make it very large.
- Give the ground its own light: a soft glow behind the subject, or a clear shadow on it.
- Draw the subject first in the page, then the text, so that no shape covers a word. The
  script cannot see text on a dark part of a drawing: look for it.
- Make two versions that differ in more than colour, for example dark and close against
  light and graphic. Show both and let the user choose.

If it still looks flat or strange after three rounds, stop. Use type alone, or ask for a photo.
