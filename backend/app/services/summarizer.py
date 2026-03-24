from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Insight, Paper
from app.services.llm import generate_summary


async def generate_paper_insight(paper: Paper, db: AsyncSession) -> Insight:
    existing = await db.execute(select(Insight).where(Insight.paper_id == paper.id))
    insight = existing.scalar_one_or_none()

    result = await generate_summary(paper.title, paper.abstract, paper.raw_content)

    if insight:
        insight.summary = result.get("summary", "")
        insight.key_contributions = result.get("key_contributions", [])
        insight.math_insights = result.get("math_insights", [])
        insight.benchmarks = result.get("benchmarks", [])
        insight.challenges = result.get("challenges", [])
    else:
        insight = Insight(
            paper_id=paper.id,
            summary=result.get("summary", ""),
            key_contributions=result.get("key_contributions", []),
            math_insights=result.get("math_insights", []),
            benchmarks=result.get("benchmarks", []),
            challenges=result.get("challenges", []),
        )
        db.add(insight)

    await db.commit()
    await db.refresh(insight)
    return insight
