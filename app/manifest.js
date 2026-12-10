export default function manifest() {
  return {
    id: "/",
    name: "Daybook",
    short_name: "Daybook",
    description: "Your activities, moods, and daily journal.",
    start_url: "/",
    display: "standalone",
    background_color: "#faf9f6",
    theme_color: "#faf9f6",
    icons: [
      { src: "/daybook-192.png", sizes: "192x192", type: "image/png" },
      {
        src: "/daybook-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any maskable",
      },
    ],
  };
}
