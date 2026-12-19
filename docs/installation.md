# Private installation

Use a Make account with access to **Custom Apps** and a development organization you control. Keep the app private during verification. The Node package is a build project. The deliverable is a ZIP of native app sections, scenarios and documentation.

## Get the definitions

From a clean source checkout, use the commands in [the README](../README.md#build-the-app-offline). If you received a built archive, compare its SHA-256 digest with the approved candidate before extracting it. Open only reviewed files.

The ZIP is a source distribution. **Import blueprint** takes one JSON file from `scenarios/` after the app is installed. It cannot install the app from this ZIP.

## Create the app

1. In Make, open **Custom Apps** and select **Create app**. Choose the internal name `avatcado`, label **Avatcado**, English, global audience and theme `#2F6440`. Copy the description from `app.json`. Leave visibility private. The name must be available in the target environment.
2. Upload `icon.png`. It is the Avatcado mark at 512 by 512 pixels with a transparent background. See [Make app logos](https://developers.make.com/custom-apps-documentation/create-your-first-app/app-logo).
3. Add a **Basic** API-key connection named **Avatcado**. Configure its parameters and communication from the two connection sections below. The password parameter references the entered key during the connection check. Modules use the protected connection value.
4. Add the base section. For each directory under `modules/`, create a blank module using its `module.json` descriptor. Choose **Action** for type 4, **Search** for type 9 and **Universal** for type 12. Assign the Avatcado connection to every module.
5. Copy each section into its matching editor tab and save it. After creating the modules, add the app's groups. Review the saved version against the source files before connecting a test account.

| Source file | Make component or tab |
| --- | --- |
| `app.json` | App settings |
| `connection/connection.json` | Connection type and label |
| `connection/parameters.iml.json` | Connection parameters |
| `connection/api.iml.json` | Connection communication |
| `base.iml.json` | App Base |
| `modules/<name>/module.json` | Module name, type, label and description |
| `modules/<name>/parameters.iml.json` | Static parameters |
| `modules/<name>/expect.iml.json` | Mappable parameters |
| `modules/<name>/api.iml.json` | Communication |
| `modules/<name>/interface.iml.json` | Interface |
| `modules/<name>/samples.iml.json` | Samples |
| `groups.iml.json` | Groups |

Make assigns the connection's internal identifier. Bind the actual connection through the editor. The source repository also includes an offline SDK rehearsal illustrating the section mapping. It has no authenticated upload mode.

## Test in a scenario

Create a new scenario as the app author. Choose **Import blueprint** and open the checkout JSON. Save the scenario in your development organization and confirm installation there if Make asks. A private app is visible to the author until installed in an organization. Match each module to its installed name and major version. The examples target `avatcado` version 1. If your private app has a different name, update only the app prefix of each module reference in a local copy.

Select an Avatcado connection containing a test key. Start with **Run once** and keep scheduling disabled. Verify that changing the key to a deliberately invalid value prevents creating a connection. Confirm the editor hides the key and request data before testing any other scenario. Follow [the scenario checklist](scenarios.md) and [the security policy](../SECURITY.md).

Make documents [creating a custom app](https://developers.make.com/custom-apps-documentation/create-your-first-app/create-your-app), [private visibility](https://developers.make.com/custom-apps-documentation/create-your-first-app/app-visibility) and [blueprint imports](https://help.make.com/blueprints).
