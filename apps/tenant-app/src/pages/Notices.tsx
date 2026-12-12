import {
  noticeSchema,
  type Notice,
} from "@smth-nice/shared";
import { formatDateTime } from "../lib/format.js";
import { useApiData } from "../lib/useApiData.js";

const noticesResponseSchema = noticeSchema.array();

export default function Notices({ onUnauthorized }: { onUnauthorized: () => void }) {
  const { data: notices, loading, error } = useApiData<Notice[]>(
    "/api/v1/notices",
    noticesResponseSchema,
    onUnauthorized,
    "Unable to load notices. Please try again.",
  );

  return (
    <section aria-labelledby="notices-title">
      <p className="eyebrow">TENANT PORTAL</p>
      <h1 id="notices-title">Notices</h1>
      {loading && <p className="status-message" role="status">Loading notices…</p>}
      {!loading && error && <p className="error-message" role="alert">{error}</p>}
      {!loading && !error && notices?.length === 0 && (
        <p className="empty-state" role="status">There are no notices at the moment.</p>
      )}
      {!loading && !error && notices && notices.length > 0 && (
        <div className="content-list">
          {notices.map((notice) => (
            <article className="card notice-card" key={notice.id}>
              <h2>{notice.title}</h2>
              <p className="notice-body">{notice.body}</p>
              <p className="item-date">
                Published{" "}
                <time dateTime={notice.publishedAt}>{formatDateTime(notice.publishedAt)}</time>
              </p>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
