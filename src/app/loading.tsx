// Shown while the page waits for its data: the same shape as the page, so the
// real content replaces it without a jump.
export default function Loading() {
  return (
    <div className="skelPage" aria-busy="true" aria-label="Loading">
      <div className="skelHeader">
        <span className="sk" style={{ width: 110, height: 22 }} />
        <span className="sk" style={{ width: 320, height: 38, borderRadius: 999 }} />
        <span className="sk" style={{ width: 120, height: 38, borderRadius: 999 }} />
      </div>
      <div className="skelHero">
        <span className="sk" style={{ width: "62%", height: 60 }} />
        <span className="sk" style={{ width: "44%", height: 60 }} />
        <span className="sk" style={{ width: "34%", height: 18 }} />
      </div>
      <div className="skelGrid">
        {[0, 1, 2, 3].map((i) => (
          <div className="skelCard" key={i}>
            <span className="sk" style={{ width: "50%", height: 22 }} />
            <span className="sk" style={{ height: 54 }} />
            <span className="sk" style={{ height: 54 }} />
            <span className="sk" style={{ width: "70%", height: 54 }} />
          </div>
        ))}
      </div>
    </div>
  );
}
