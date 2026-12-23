# Distributor 360

A salesman's visit note becomes a draft order and follow-up through Claude (MCP). The app has no AI inside.

## Put it online
1. Unzip the download. On github.com: New repository > name it distributor-360 > Private > Create.
2. Click "uploading an existing file". Open the unzipped distributor-360 folder, select everything inside, drag it in, then "Commit changes".
   The repository's first page must show api, lib, package.json and vercel.json.
3. On vercel.com: Add New > Project > import distributor-360. Framework preset: Other.
4. Before clicking Deploy, open Environment Variables and add:
   - APP_PASSWORD: a password you will give the reviewers
   - MCP_KEY: 30 or more random letters and numbers (no spaces or symbols)
5. Deploy. Then in the project: Storage > Create Database > Neon (Postgres), free plan > connect it to this project.
   Keep the default variable prefix, so that DATABASE_URL is created.
6. Deployments > latest > "..." > Redeploy.
7. Open your main address (https://your-project.vercel.app). Username: demo. Password: APP_PASSWORD.

## Connect Claude
1. In Claude: Customize > Connectors > Add custom connector.
2. Name: Distributor 360. URL: https://your-project.vercel.app/mcp/YOUR_MCP_KEY
3. Sign-in: none. In a new chat, turn the connector on from the + menu.

Test message:
> Visited Sharma Store. Wants 10 cartons of biscuits and 5 of mango juice. Will pay 5000 pending on Friday. Salesman Ravi.

Then: "What is pending this week?"

## Notes for reviewers
- Anyone with the MCP URL can write to this demo, so share it only with them.
- Demo data only. Do not enter real customer details.
