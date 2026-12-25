import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router"
import DocsLayout from "@/components/site/DocsLayout"
import SiteLayout from "@/components/site/SiteLayout"
import { LegacyExample, LegacyType } from "@/components/site/LegacyRedirects"
import { ModelProvider } from "@/lib/records"
// 公开站
import Home from "@/routes/Home"
import Landing from "@/routes/Landing"
import Data from "@/routes/Data"
import Match from "@/routes/Match"
import Player from "@/routes/Player"
import My from "@/routes/My"
import Competition from "@/routes/Competition"
import Season from "@/routes/Season"
import Venue from "@/routes/Venue"
import Draw from "@/routes/Draw"
import Search from "@/routes/Search"
import Model from "@/routes/Model"
import Entities from "@/routes/Entities"
import Dictionary from "@/routes/Dictionary"
import Examples from "@/routes/Examples"
import TypeDetail from "@/routes/TypeDetail"
import Developers from "@/routes/Developers"
import About from "@/routes/About"
import NotFound from "@/routes/NotFound"
import "./index.css"

/** /docs/* → /model/sim/*，保留后半段路径 */
function DocsRedirect() {
  const { pathname } = useLocation()
  return <Navigate to={pathname.replace(/^\/docs/, "/model/sim")} replace />
}

function LegacyMy() {
  const { pathname, search, hash } = useLocation()
  return <Navigate replace to={{ pathname: pathname.replace(/^\/me/i, "/my"), search, hash }} />
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <ModelProvider>
        <Routes>
          {/* 公开站 */}
          <Route element={<SiteLayout />}>
            <Route path="/" element={<Landing />} />
            <Route path="/data" element={<Home />} />
            <Route path="/data/:type" element={<Data />} />
            <Route path="/matches/:id" element={<Match />} />
            <Route path="/players/:id" element={<Player />} />
            <Route path="/my/:tab?" element={<My />} />
            <Route path="/me/:tab?" element={<LegacyMy />} />
            <Route path="/competitions/:id" element={<Competition />} />
            <Route path="/seasons/:id" element={<Season />} />
            <Route path="/venues/:id" element={<Venue />} />
            <Route path="/draws/:id" element={<Draw />} />
            <Route path="/search" element={<Search />} />
            <Route path="/model" element={<Model />} />
            <Route path="/model/sim" element={<DocsLayout />}>
              <Route index element={<Entities />} />
              <Route path="dictionary" element={<Dictionary />} />
              <Route path="examples" element={<Examples />} />
              <Route path="examples/:name" element={<Examples />} />
              <Route path="types/:name" element={<TypeDetail />} />
            </Route>
            <Route path="/developers" element={<Developers />} />
            <Route path="/about" element={<About />} />

            {/* 旧路径：列表都并入了 /data/<entity> */}
            <Route path="/matches" element={<Navigate to="/data/match" replace />} />
            <Route path="/players" element={<Navigate to="/data/person" replace />} />
            <Route path="/competitions" element={<Navigate to="/data/competition" replace />} />
            <Route path="/venues" element={<Navigate to="/data/venue" replace />} />
            <Route path="/docs/*" element={<DocsRedirect />} />
            <Route path="/docs" element={<Navigate to="/model/sim" replace />} />
            <Route path="/entities" element={<Navigate to="/model/sim" replace />} />
            <Route path="/schema" element={<Navigate to="/model/sim/dictionary" replace />} />
            <Route path="/examples" element={<Navigate to="/model/sim/examples" replace />} />
            <Route path="/examples/:name" element={<LegacyExample />} />
            <Route path="/types/:name" element={<LegacyType />} />

            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </ModelProvider>
    </BrowserRouter>
  </StrictMode>,
)
