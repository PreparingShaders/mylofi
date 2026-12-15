"""Pydantic contracts for the weight journal."""

from datetime import date
from typing import Literal, Optional

from pydantic import BaseModel, Field, model_validator


WeightDirection = Literal["down", "same", "up"]


class WeightMeasurementCreate(BaseModel):
    weight_kg: Optional[float] = Field(None, ge=30, le=300)
    direction: Optional[WeightDirection] = None
    measured_on: Optional[date] = None
    tz_offset: Optional[int] = None

    @model_validator(mode="after")
    def _exactly_one_value(self):
        has_weight = self.weight_kg is not None
        has_direction = self.direction is not None
        if has_weight == has_direction:
            raise ValueError("Передайте ровно одно из полей: weight_kg или direction")
        return self


class WeightMeasurementResponse(BaseModel):
    id: int
    measured_on: date
    weight_kg: Optional[float] = None
    direction: Optional[str] = None
    is_approximate: bool = False
    source: str = "manual"
    weight_jump: bool = False


class WeightSeriesResponse(BaseModel):
    points: list[WeightMeasurementResponse] = []
    start_weight_kg: Optional[float] = None
    end_weight_kg: Optional[float] = None
    trend_kg_week: Optional[float] = None
    qualitative_trend: Optional[str] = None
    adaptive_tdee: Optional[float] = None
    coverage: float = 0.0
    confidence: float = 0.0
