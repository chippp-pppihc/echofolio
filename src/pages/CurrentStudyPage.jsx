import { useContext, useEffect, useState } from "react";
import { ArrowRight, BookMarked, Library, LoaderCircle } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { AppContext } from "../App";
import FolioFrame from "../components/FolioFrame";
import { api } from "../lib/api";

export default function CurrentStudyPage() {
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();
  const { showNotice } = useContext(AppContext);

  useEffect(() => {
    api
      .currentStudy()
      .then((passage) => {
        if (passage?.status === "ready") {
          navigate(`/passage/${passage.id}?resume=1`, { replace: true });
          return;
        }
        setLoading(false);
      })
      .catch((error) => {
        showNotice(error.message, "error");
        setLoading(false);
      });
  }, []);

  if (loading) {
    return (
      <div className="page-loading">
        <LoaderCircle size={25} className="spin" />
        <span>Loading</span>
      </div>
    );
  }

  return (
    <FolioFrame variant="current-study">
    <div className="current-study-page">
      <section className="current-study-empty">
        <div className="current-study-empty__mark">
          <BookMarked size={28} />
        </div>
        <h1>No current study</h1>
        <Link className="button button--primary" to="/library">
          <Library size={17} />
          Library
          <ArrowRight size={16} />
        </Link>
      </section>
    </div>
    </FolioFrame>
  );
}
