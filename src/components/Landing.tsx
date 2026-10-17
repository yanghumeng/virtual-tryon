export function Landing({ onStart }: { onStart: () => void }) {
  return (
    <section className="sheet intro">
      <p className="kicker">Atelier · 品牌演示</p>
      <h1>把两张全身照，穿成一套造型。</h1>
      <p className="lede">
        这是给服装品牌看的三维试衣原型。上传正面和侧面，生成轻量人体，在画布里旋转、换装、改配色，再把效果图带走。
      </p>
      <ol className="steps">
        <li><strong>拍照</strong><span>正面与侧面全身，原图不保留。</span></li>
        <li><strong>成身</strong><span>重建为可在手机上转动的 GLB。</span></li>
        <li><strong>上身</strong><span>五套服装，一键试穿，可调肩、腰、身高。</span></li>
      </ol>
      <button type="button" className="primary" onClick={onStart}>开始试衣</button>
    </section>
  )
}
