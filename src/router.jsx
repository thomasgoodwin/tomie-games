import { createBrowserRouter } from "react-router-dom";
import NotFound from "./pages/NotFound/NotFound";
import Jeopardy from "./pages/Jeopardy/Jeopardy"
import Karaoke from "./pages/Karaoke/Karaoke";
import KaraokeHome from "./pages/Karaoke/KaraokeHome";
import KaraokeLayout from "./pages/Karaoke/KaraokeLayout";
import MySongs from "./pages/Karaoke/MySongs";
import KaraokeAdmin from "./pages/KaraokeAdmin/KaraokeAdmin";
import VillageSim from "./pages/VillageSim/VillageSim";
import Monte from "./pages/Monte/Monte";
import PendragonStore from "./pages/PendragonStore/PendragonStore";
import App from './App.jsx';

const router = createBrowserRouter([
  {
    path: "/",
    errorElement: <NotFound />,
    children: [
      {
        index: true,
        element: <App />,
      },
      {
        path: "jeopardy",
        element: <Jeopardy />,
      },
      {
        element: <KaraokeLayout />,
        children: [
          {
            path: "karaoke",
            element: <KaraokeHome />,
          },
          {
            path: "karaoke/my-songs",
            element: <MySongs />,
          },
          {
            path: "karaoke/:id",
            element: <Karaoke />,
          },
          {
            path: "karaoke-admin",
            element: <KaraokeAdmin />,
          },
        ],
      },
      {
        path: "village-sim",
        element: <VillageSim />,
      },
      {
        path: "monte",
        element: <Monte />,
      },
      {
        path: "monte/:roomId",
        element: <Monte />,
      },
      {
        path: "pendragon-store",
        element: <PendragonStore />,
      },
    ],
  },
]);

export default router;