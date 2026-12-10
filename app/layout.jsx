import "./style.css";
export const metadata = {
  title: "Daybook · Personal journal",
  description: "Your activities, moods, and daily journal.",
};
export default function Layout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}

export const viewport = {
  width: "device-width",
  initialScale: 1,
  interactiveWidget: "resizes-content",
};
