# One page, one picture

Start from this and change the look for each brief. One idea for each picture.

```html
<!DOCTYPE html>
<html lang="en">
<meta charset="utf-8">
<style>
  @font-face { font-family: Display; font-weight: 400 700;
    src: url("file:///<canvas-arwen dir>/assets/fonts/LibreBaskerville/LibreBaskerville-Variable.ttf"); }
  * { box-sizing: border-box; margin: 0; }
  body { width: 1080px; height: 1350px; padding: 96px; overflow: hidden;
    display: flex; flex-direction: column; justify-content: space-between;
    background: #f4efe6; color: #1d2a24; font: 44px/1.35 Display, serif; }
  h1 { font-size: 120px; line-height: 1.3; text-wrap: balance; }
</style>
<body><h1>Heading</h1><p>One line.</p></body>
</html>
```

- **Height** is the chosen size: 1350, 1080 or 1920. For a Story use 250 px padding or
  more at the top and bottom.
- **Fonts:** the user's font file, or one from
  [canvas-arwen](../../canvas-arwen/references/fonts.md). Look at accents and other
  scripts: a missing letter comes from another font. Below a line height of 1.3, an accent on
  a capital can touch the line above.
- **Photo:** `<img>` with `object-fit: cover`, and `object-position` to keep the subject.
  Use `filter` for colour only. Text over a photo needs a plain panel or a dark gradient;
  the contrast check works only on plain colours, and not on text inside an SVG.
- **Do not use:** scripts (they do not run), frames, remote files, or CSS `content` for
  words (the check cannot read it).
- **Slides:** put the shared style in `style.css` in the same folder. Give a carousel one
  fixed place for the heading and one for the page mark. The first slide must work alone.
- **Craft:** one large thing, then space. Not a centred stack on each slide, not a
  purple gradient, not an emoji as decoration. See
  [posters](../../canvas-arwen/references/posters-og.md).
