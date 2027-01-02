Feature: Bookmarks
  As a player who keeps going back to the same places
  I want to save my own bookmarks, see them on the map and have them on every device
  So that I find my farms, bases and portals again

  # Personal bookmarks (src/bookmarks/): added in the Bookmarks dialog or from
  # the Map view's menu, edited in their row, an Overworld one linked with a
  # Nether one as a portal, hidden without being deleted, drawn on the Map
  # view's Bookmarks layer and synced as the `bookmarks` collection.

  @bookmarks
  Scenario: A bookmark I add is listed, counted and drawn on the map
    Given the app is loaded with mock shop data
    When I open the Bookmarks dialog
    Then the Bookmarks dialog lists no bookmarks
    When I add the bookmark "Iron farm" at 120, 64, -340
    Then the Bookmarks dialog lists "Iron farm" at "120, 64, -340"
    And the Bookmarks button counts 1
    When I edit "Iron farm" to be called "Gold farm"
    Then the Bookmarks dialog lists "Gold farm" at "120, 64, -340"
    When I close the Bookmarks dialog
    And I choose the "Map" tab
    Then the map shows the bookmarks "Gold farm"
    When I turn the "Bookmarks" layer off
    Then the map shows no bookmarks

  @bookmarks @error
  Scenario: Coordinates outside the world are refused, and nothing is added until they are right
    Given the app is loaded with mock shop data
    When I open the Bookmarks dialog
    And I add the bookmark "Sky base" at 0, 400, 0
    Then the bookmark form says "Enter a whole number for Y (-64 to 320)."
    And the Bookmarks dialog lists no bookmarks
    When I add the bookmark "Far lands" at 30000001, 64, 0
    Then the bookmark form says "Enter a valid whole number for X."
    And the Bookmarks dialog lists no bookmarks
    When I add the bookmark "Sky base" at 0, 250, 0
    Then the Bookmarks dialog lists "Sky base" at "0, 250, 0"
    And the bookmark form shows no error

  @bookmarks @error
  Scenario: An edit that leaves the world is refused, and the bookmark keeps its place
    Given I have the bookmarks:
      | label     | world     | x   | y  | z    |
      | Iron farm | Overworld | 120 | 64 | -340 |
    And the app is loaded with mock shop data
    When I open the Bookmarks dialog
    And I edit "Iron farm" to lie at -64, -65, 0
    Then the bookmark being edited says "Enter a whole number for Y (-64 to 320)."
    When I cancel the edit
    Then the Bookmarks dialog lists "Iron farm" at "120, 64, -340"

  @bookmarks @keyboard
  Scenario: The keyboard adds, edits and cancels, and the focus stays where I work
    Given the app is loaded with mock shop data
    When I open the Bookmarks dialog with the keyboard
    And I fill in the bookmark "Iron farm" at 120, 64, -340 and press Enter
    Then the Bookmarks dialog lists "Iron farm" at "120, 64, -340"
    And the bookmark label field has the focus, empty for the next one
    When I press Enter on the Edit button of "Iron farm"
    Then the label being edited has the focus and holds "Iron farm"
    When I type "Gold farm" as the label and press "Escape"
    Then the Bookmarks dialog lists "Iron farm" at "120, 64, -340"
    And the Edit button of "Iron farm" has the focus
    When I press Enter on the Edit button of "Iron farm"
    And I type "Gold farm" as the label and press "Enter"
    Then the Bookmarks dialog lists "Gold farm" at "120, 64, -340"
    And the Edit button of "Gold farm" has the focus
    When I press "Escape"
    Then the Bookmarks dialog is closed, its button focused

  @bookmarks @touch
  Scenario: On a phone a long press on the map adds a bookmark there
    Given the screen is a phone's, 390 pixels wide
    And the app is loaded with mock shop data
    When I tap the "Map" tab
    And I tap the middle of the map
    And I long-press the middle of the map
    And I tap "Add bookmark here" in the map's menu
    Then the Bookmarks dialog shows only its add form, at the tapped spot, Y 128
    When I type the label "Spawn base" and tap Add
    Then the Bookmarks dialog is closed
    And the map shows the bookmarks "Spawn base"
    And the Bookmarks button counts 1

  @bookmarks @portal
  Scenario: An Overworld bookmark linked with a Nether one is one portal, on the map in both worlds
    Given I have the bookmarks:
      | label       | world     | x   | y   | z    |
      | Portal Base | Overworld | 800 | 64  | -160 |
      | Hub         | Nether    | 96  | 128 | -20  |
    And the app is loaded with mock shop data
    When I open the Bookmarks dialog
    And I link "Portal Base" with "Hub"
    Then the Bookmarks dialog lists only "Portal Base / Hub" at "800, 64, -160" and in the Nether at "96, 128, -20"
    And I should see the message "Linked Portal Base / Hub"
    When I close the Bookmarks dialog
    And I choose the "Map" tab
    Then the map shows the bookmarks "Portal Base / Hub"
    When I switch the results map to "Nether"
    Then the map shows the bookmarks "Portal Base / Hub"
    When I click the bookmark "Portal Base / Hub" on the map
    Then the map shows "Portal Base / Hub" selected at "Nether: 96, 128, -20"

  @bookmarks
  Scenario: A bookmark I turn off stays in the list but leaves the map
    Given I have the bookmarks:
      | label     | world     | x   | y  | z    |
      | Iron farm | Overworld | 120 | 64 | -340 |
      | Home      | Overworld | -40 | 70 | 25   |
    And the app is loaded with mock shop data
    When I choose the "Map" tab
    Then the map shows the bookmarks "Iron farm, Home"
    When I open the Bookmarks dialog
    And I turn "Iron farm" off in the Bookmarks dialog
    Then "Iron farm" is listed as hidden from the map
    When I close the Bookmarks dialog
    Then the map shows the bookmarks "Home"
    When I open the Bookmarks dialog
    And I turn "Iron farm" on in the Bookmarks dialog
    And I close the Bookmarks dialog
    Then the map shows the bookmarks "Iron farm, Home"

  @bookmarks @back
  Scenario: Back from a bookmark shown on the map opens the Bookmarks dialog again, at that bookmark
    Given I have the bookmarks:
      | label  | world     | x   | y  | z   |
      | First  | Overworld | 100 | 64 | 100 |
      | Second | Overworld | 200 | 64 | 200 |
    And the app is loaded with mock shop data
    When I open the Bookmarks dialog
    And I show "Second" on the map from the Bookmarks dialog
    Then the map shows "Second" selected at "Overworld: 200, 64, 200"
    When I go back in the browser
    Then the Bookmarks dialog is open, the focus on "Show Second on map"
    When I go forward in the browser
    Then the map shows "Second" selected at "Overworld: 200, 64, 200"

  @bookmarks @sync
  Scenario: Bookmarks follow me from one device to the other
    Given my laptop and my phone are synced
    When I add the bookmark "Iron farm" at 120, 64, -340 on my laptop
    Then my phone lists the bookmark "Iron farm" at "120, 64, -340"
    And my phone's Bookmarks button counts 1
    When I delete the bookmark "Iron farm" on my phone
    Then my laptop lists no bookmarks
    And my laptop's Bookmarks button counts 0
