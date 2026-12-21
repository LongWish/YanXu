const { activeRecord, command, db } = require('./db')

function isProjectCompleted(total, approved) {
  return total > 0 && total === approved
}

async function completedProjects(projectIds) {
  if (!projectIds.length) return new Set()
  const aggregate = command.aggregate
  const { data } = await db.collection('tasks').aggregate()
    .match({ projectId: command.in(projectIds), deletedAt: activeRecord() })
    .group({
      _id: '$projectId',
      total: aggregate.sum(1),
      approved: aggregate.sum(aggregate.cond({
        if: aggregate.eq(['$status', 'approved']), then: 1, else: 0
      }))
    })
    .limit(projectIds.length)
    .end()
  return new Set(data.filter(row => isProjectCompleted(row.total, row.approved)).map(row => row._id))
}

module.exports = { isProjectCompleted, completedProjects }
