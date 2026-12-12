---
chapter: 0
title: Start here
question: What happens to one food order after the customer taps "Order", and how do I use these lessons?
oneLine: Data engineering is building and running the journey of data from the app that creates it to the people who ask questions of it, so that the answers are correct, on time, affordable and safe.
minutes: 4
---

At 8:14 PM, Priya orders a paneer wrap on QuickBite, a made-up food delivery app. To her it is one tap. To a data engineer it is order 9137, and it is about to be saved, copied out, stored cheaply, cleaned, organised and finally used to answer questions such as "How much did we earn from wraps this week?". These lessons follow that single order from start to finish. This page gives you the whole map before you zoom in.

## In everyday life

Think of a letter. You drop it in a postbox and forget about it. Behind that one action there is collection, sorting, transport, a local office and a person who walks it to a door, plus someone checking that nothing is lost and nothing is opened on the way. Nobody notices the postal system until a letter goes missing. Data engineering is the postal system for data: mostly invisible, and judged by whether the right thing arrives, intact, on time.

## 0.1 The story of one order (Foundation)

Every lesson zooms into one part of this picture.

```flow
title: One order, from the app to an answer
Main path | App database: one row in Postgres -> Event log: change copied to Kafka -> Data lake: raw Parquet files -> Batch jobs: clean, join, total -> Warehouse: star schema -> Dashboard: SQL answers
Live path | Event log -> Stream job: Flink -> Fast store: Redis -> Rider map: seconds old
Around it | Orchestrator: when each step runs -> Quality checks: stop bad data -> Cloud: rented machines -> Security: protect personal data
```

Read the main path left to right. The app saves the order as one row in a database built for single orders, not big questions. Each change is copied out as a small message and kept untouched in cheap storage, so anything can be rebuilt later. Large jobs clean and join the data, and the result is shaped into tables that make questions short and fast.

The live path exists because Priya wants to watch her rider now, not tomorrow. Choosing between the cheap slow route and the costly fast one is a decision you will make for every need: how fresh does this data have to be? The third lane is not a step; it wraps every step.

You can see both ends of the story in the sandbox. [Open the broken first attempt](#/sandbox?preset=naive), where analysts query the app database directly. Then [open the finished platform](#/sandbox?preset=hybrid) and find the two dashboards: one a few seconds old, one a day old.

## 0.2 How to use the lessons (Foundation)

Every lesson has the same shape, so you always know where you are.

| Part | What it gives you |
|---|---|
| Opening and "In everyday life" | Where the order is now, the question, and an ordinary-life comparison |
| Numbered sections | One idea each, tagged Foundation (must know), Core (expected in interviews) or Advanced (shows depth), with sandbox links, simulators, runnable SQL and flow diagrams |
| Wrong vs right | The mistakes interviewers listen for, and what to say instead |
| Revise in 60 seconds, Practice | The facts to remember, then questions with hidden answers |
| Next | How the lesson hands the order on |

Revise in the time you have:

| Time | What to do |
|---|---|
| 10 minutes | Read the one-line summary and "Revise in 60 seconds" of each lesson |
| 30 minutes | Add the flow diagrams and tables, and open one sandbox link per lesson |
| 1 hour or more | Read one lesson in full, then answer its practice questions before opening the answers |

Each chapter answers one question about the order and needs only what came before it.

| Chapter | The question it answers | Picks up from |
|---|---|---|
| 1 Where data lives | Where is the order saved, and where should we copy it for analysis? | The story above |
| 2 Data formats | In what file shape should the copy be written? | 1: there is a lake and a warehouse to fill |
| 3 SQL for data engineers | How do we ask questions of the stored data? | 2: the data is in readable tables |
| 4 Data pipelines | How does data move from the app to the warehouse every day, safely? | 3: we can query, now we automate |
| 5 Data modeling | How should the tables be organised so questions are easy? | 4: the pipeline delivers data |
| 6 Batch processing | How do we process millions of orders at once? | 5: we know the target tables |
| 7 Stream processing | How do we handle each order the moment it happens? | 6: batch is too slow for live tracking |
| 8 Batch or streaming? | Which one do we choose, and when both? | 6 and 7: two tools, one choice |
| 9 The modern data stack | Which real tools do each of these jobs? | 1 to 8: the ideas, now with product names |
| 10 Data quality | How do we know the numbers are right? | 9: the stack runs, now we trust it |
| 11 Data in the cloud | What do AWS, Azure and Google Cloud call each piece? | 9: the same tools, rented |
| 12 Security and governance | How do we protect personal data like Priya's phone number? | 11: the data now sits in the cloud |
| 13 System design | How do we design all of this for a new problem and explain it? | The whole picture |
| 14 Mistakes and decision flows | What do I re-read the night before an interview? | 1 to 13: every decision in one place |

## Revise in 60 seconds

- One order runs through every lesson: Priya's paneer wrap, order 9137, placed at 8:14 PM.
- Around every step: orchestration, quality checks, cloud services and security.
- Main path: app database, event log, data lake, batch jobs, warehouse, dashboard.
- Live path: the same events feed a stream job and a fast store for the rider map.
- The recurring decision is freshness: how quickly must this data arrive, and what is that worth?

## Next

The order has just been written as one row in the app's database. Chapter 1 asks where that row lives, why that database is the wrong place for big questions, and where a copy should go instead.
