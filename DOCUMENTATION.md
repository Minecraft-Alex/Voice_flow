# 📚 Documentation Guide

This document explains the documentation structure for the Voiceflow 1.0 project.

## Files Overview

### 1. **README.md** ← START HERE
**Purpose:** Primary entry point for anyone cloning the repository.

**Contains:**
- Quick start instructions (install, configure, run)
- Full project structure with file descriptions
- Environment variables reference
- REST API endpoints reference
- WebSocket protocol documentation
- Example curl commands
- Integration test instructions
- Available tools overview
- Analytics logging explanation
- Deployment guides (Docker, cloud platforms)
- Technology stack summary

**Audience:** All developers, DevOps, first-time users

---

### 2. **ARCHITECTURE_REVIEW.md** ← FOR DEEP TECHNICAL DIVES
**Purpose:** Comprehensive technical documentation for developers building features or scaling the system.

**Contains:**
- Executive summary of system design
- State Management (Redis, session schema, lifecycle)
- Inference Logic (LLM integration, message formatting, intent detection, system prompts)
- Voice Pipeline (STT, LLM, TTS handoffs, WebSocket protocol, barge-in handling)
- Error recovery mechanisms
- Integration points for future features
- Configuration summary
- Complete flow diagrams

**Audience:** Backend developers, system architects, feature integrators

---

## How to Use This Documentation

### 🚀 I'm cloning this project for the first time
1. Read **README.md** (Quick Start section)
2. Follow the installation steps
3. Run the integration tests

### 🔧 I'm adding a new feature or modifying the codebase
1. Read **ARCHITECTURE_REVIEW.md** (Section 2-3)
2. Understand the relevant component interactions
3. Check integration points (Section 4)

### 🐛 I'm debugging or troubleshooting
1. Check **README.md** (Deployment and Technology Stack sections)
2. Review **ARCHITECTURE_REVIEW.md** (Voice Pipeline sections for error handling)

### 📈 I'm scaling or deploying to production
1. Read **README.md** (Deployment section)
2. Check **ARCHITECTURE_REVIEW.md** (Configuration Summary)

---

## Documentation Maintenance

- **README.md:** Update when adding new API endpoints, environment variables, or deployment methods
- **ARCHITECTURE_REVIEW.md:** Update when restructuring core services or adding major architectural changes
- Keep both documents in sync regarding file paths and component descriptions

---

**Last Updated:** March 9, 2026
