"""The app's settings that are the same on all of a person's devices (``synced.py``), behind the dashboard's own
sign-in.

  GET    /synced                     {"rev", "settings": [{"id", "value", "at", "since"}]}, never a key
  PUT    /synced                     {"device", "follow": {id: {"value", "at"}}, "leave": [id]}. Answers as GET does
  DELETE /synced/devices/{id}        a device that signs out
  GET    /synced/{id}/secrets        a setting's keys: {name: {"at", "value"}}
  PUT    /synced/{id}/secrets        {"secrets": {name: {"at", "value"}}}. Answers as GET does
"""

from __future__ import annotations

import sys

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

synced = sys.modules["usual_bot_plugin"].synced
router = APIRouter()


class Change(BaseModel):
    device: str
    follow: dict[str, dict] = {}
    leave: list[str] = []


class Secrets(BaseModel):
    secrets: dict[str, dict] = {}


def _asked(work, *args) -> dict:
    try:
        return work(*args)
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from None


@router.get("/synced")
def read() -> dict:
    return synced.public()


@router.put("/synced")
def change(new: Change) -> dict:
    return _asked(synced.change, new.device, new.follow, new.leave)


@router.delete("/synced/devices/{device}")
def forget(device: str) -> dict:
    return _asked(synced.forget, device)


@router.get("/synced/{setting}/secrets")
def secrets(setting: str) -> dict:
    return synced.secrets(setting)


@router.put("/synced/{setting}/secrets")
def put_secrets(setting: str, new: Secrets) -> dict:
    return _asked(synced.put_secrets, setting, new.secrets)
